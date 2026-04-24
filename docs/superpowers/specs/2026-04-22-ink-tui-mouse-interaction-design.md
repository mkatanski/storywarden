# Ink TUI Mouse Interaction Design — 2026-04-22

## Goal

Bring the codex-dm TUI's mouse behavior to parity with Claude Code's
fullscreen mode: mouse wheel scrolls the chat, click-drag selects text in
the scrollback, mouse release copies the selection to the system clipboard.
The input box and status chrome stay pinned while all this happens.

This supersedes the earlier `useMouseWheelScroll` hook, which wires a raw
`process.stdin` listener that Ink's own parser starves — wheel events
never reach it, and mouse drag fragments leak into the input box.

## Scope

In v1:

- Single mouse-event source inside Ink's `useInput`.
- Wheel up / wheel down → scroll viewport (half-page-ish step).
- Mouse press → begin selection at the clicked cell.
- Mouse drag (button-held motion) → update selection end.
- Mouse release → commit the selected text, copy via OSC 52, flash
  "Copied N characters" in the footer for ~1.5 s.
- Visual selection renders as an inverse-video highlight on the affected
  line chunks inside the scrollback viewport. Selected GM slices lose
  ANSI color (plain text + inverse) to keep rendering tractable.
- Input box is entirely excluded from the selectable region — clicks /
  drags there produce no selection.
- `Esc` cancels an active selection (removes highlight, does not copy).
- Native terminal selection is gone (expected trade-off; documented in the
  README).

Deferred to v2:

- Double-click word select, triple-click line select.
- Shift-arrow / shift-wheel selection extend.
- Click-to-position-cursor inside the input box.
- Click-to-open-URL.
- Clipboard fallbacks beyond OSC 52 (tmux paste buffer, `pbcopy`/`xclip`).
- An env-var escape hatch (`CODEX_DM_DISABLE_MOUSE=1`).

## Architecture

### Event source

```
process.stdin ─▶ Ink input parser ─▶ useInput(input, key)
                                        │
                                        ├─ App useMouse: SGR-match?
                                        │   yes → parse btn/x/y/press
                                        │         dispatch wheel|drag|click
                                        │         return (consume)
                                        │   no  → fall through
                                        │
                                        ├─ App useInput (scroll keys, popup)
                                        └─ InputBox useInput (text editing;
                                              isPrintable filter already
                                              rejects SGR fragments)
```

SGR mouse sequences arrive as `input` strings shaped like
`\[<BTN;X;Y[Mm]` (Ink strips the leading `\x1b[` but keeps the `<…`
tail). A single hook inside `App` pulls every match out of the input
and dispatches it.

### Mouse button decoding

SGR mouse event fields:

- `BTN` integer, low 2 bits encode the base button
  (0 = left, 1 = middle, 2 = right, 3 = release in mode-1000).
- Bit 5 (+32) set = motion (drag).
- Bit 6 (+64) set = wheel (64 up, 65 down).
- `M` suffix = press, `m` suffix = release (SGR only).

The parser yields a tagged event:

```ts
type MouseEvent =
  | { kind: 'wheel-up';   x: number; y: number }
  | { kind: 'wheel-down'; x: number; y: number }
  | { kind: 'press';      button: 'left' | 'middle' | 'right'; x: number; y: number }
  | { kind: 'drag';       button: 'left' | 'middle' | 'right'; x: number; y: number }
  | { kind: 'release';    x: number; y: number };
```

Coordinates are 1-indexed from the terminal (0,0 is top-left after
`-1`). `x` columns, `y` rows.

### Viewport coordinate system

The scrollback sits inside `<Box flexGrow={1}>`. It starts at
`Y_TOP = HEADER_ROWS` (currently 2) and ends at `Y_BOTTOM =
totalRows - FOOTER_ROWS - INPUT_ROWS - popupRows`. Mouse events with
`y < Y_TOP` (header) or `y >= Y_BOTTOM` (popup + input + footer) are
ignored for the purpose of selection.

To translate a terminal row into a buffer row, the scrollback exposes
the flattened lines it's currently rendering plus the `scrollOffset`
that produced them. The App keeps a `scrollbackLinesRef` (a ref to the
last-rendered flat `Line[]`) so the mouse handler can map
`(terminalRow, terminalCol)` → `(bufferLineIndex, columnInLine)` without
re-running layout.

Concretely: `bufferLineIndex = scrollOffset + (terminalRow - Y_TOP)`.
The column `columnInLine` is `terminalCol - LABEL_WIDTH`, clamped to
`[0, lineLength]`. Label columns (`you ▸`) are treated as column 0 of
the body line — clicking on the label selects from the start of the
body.

### Selection state

```ts
type Selection = {
  anchor: { line: number; col: number };
  focus:  { line: number; col: number };
  active: boolean; // true during drag
};
```

Normalized selection range (for rendering and extraction):

```ts
function normalize(s: Selection) {
  const [start, end] = [s.anchor, s.focus].sort((a, b) =>
    a.line !== b.line ? a.line - b.line : a.col - b.col
  );
  return { start, end };
}
```

Lifecycle:

- Left-press inside the scrollback viewport:
  `setSelection({anchor, focus: anchor, active: true})`.
- Left-drag (any motion event with the left button held, or SGR's
  bit-5 motion flag): `setSelection({anchor, focus: cursor, active: true})`.
- Left-release: `setSelection({..., active: false})` then commit.
- Commit: extract text from `scrollbackLinesRef` between start and end
  (joined with `\n`), strip ANSI, OSC 52 copy, set a `copiedFlash`
  timestamp. An effect clears the flash after 1500 ms.
- `Esc` when `selection !== null`: `setSelection(null)` (does not
  cancel the popup; popup handler takes priority when `showPopup`).
- Any new submit, scroll, or message append clears the selection.

### Rendering the highlight

The scrollback already renders each line as a single `<Box>` with
`<Text>` chunks. To highlight, the component receives the normalized
selection range (or `null`) and, for each rendered line whose index
falls within `[start.line, end.line]`, splits the line string into up
to three chunks:

```
[ plain (before start col) ]
[ inverse (selected slice) ]
[ plain (after end col) ]
```

For GM lines, the plain/after chunks preserve the original ANSI.
The inverse chunk has its ANSI stripped (plain text inside
`<Text inverse>`). For user/system lines (no ANSI), the three chunks
render naturally.

Single-line selection: columns bound the inverse chunk normally.
Multi-line selection: the first line is [plain-before, inverse-to-end];
middle lines are fully inverse; the last line is
[inverse-from-start, plain-after].

### Clipboard

OSC 52 only in v1. Sequence:

```
\x1b]52;c;<BASE64 of UTF-8 text>\x07
```

Written directly to `process.stdout`. Works in iTerm2, WezTerm, kitty,
Ghostty, Ghost, Alacritty (with enable-osc52), recent xterm, and tmux
with `set -g set-clipboard on`. If the terminal silently drops it, the
user still sees the "Copied N chars" flash — they can file a terminal
issue separately.

No fallback to `pbcopy`/`xclip`/tmux buffer in v1. v2 adds a platform
detector with a fallback chain.

### Scroll on mouse wheel

The current wheel handling uses `process.stdin`, which races with Ink
and does not fire. Move wheel into the same `useMouse` hook:

- Wheel up: `setScrollOffset(cur => max(0, baseOffset(cur) - wheelStep))`
  where `baseOffset(cur) = cur === STICKY_BOTTOM ? MAX_SAFE_INTEGER : cur`
  and `wheelStep = max(1, floor(viewportHeight / 4))` (same as today).
- Wheel down: `setScrollOffset(cur => cur === STICKY_BOTTOM ? STICKY_BOTTOM : cur + wheelStep)`.
- Active selection does not block wheel; selection stays put in buffer
  coordinates while the viewport scrolls, so the highlight slides off-
  screen naturally.

### Mouse tracking enable / disable

At app mount (inside a `useEffect` in `App`):

- Write `\x1b[?1002h` (button-event tracking — press/release/drag; no
  motion without buttons). `\x1b[?1003h` (any-event) would send motion
  even without a button, which is wasted bandwidth and noisy in
  `useInput`.
- Write `\x1b[?1006h` (SGR extended coordinate format).

On unmount:

- Write `\x1b[?1006l\x1b[?1002l`.

This must run exactly once per App instance. Nothing else in the codebase
touches these modes.

### InputBox / popup interaction

- InputBox's `isPrintable` already rejects `\[<\d+;\d+;\d+[Mm]`
  fragments (landed earlier). Keep it.
- The scroll popup handler (popup-priority `useInput`) still runs on
  keypresses; mouse wheel continues to scroll even with popup open (its
  handler ignores mouse-shaped input anyway).
- Clicking inside the popup does nothing in v1 (deferred).

### Failure and recovery

- If OSC 52 fails to flush (some terminals emit errors), we still show
  the flash — "Copied N chars" simply means "we attempted to copy." An
  accurate success indicator would require reading back OSC responses
  (not worth it in v1).
- If a mouse sequence comes in malformed (partial fragment across
  chunks), the regex won't match and it's dropped. SGR sequences are
  short enough that Ink parses them atomically in practice.

## Implementation structure

New / modified files:

- `src/tui/hooks/use-mouse.ts` (new) — pure parser + dispatcher. Exports
  `useMouse(handlers: MouseHandlers): void`. Handlers take typed
  `MouseEvent`s.
- `src/tui/hooks/use-selection.ts` (new) — selection reducer, OSC 52
  emit, "copied" flash state. Exposes
  `{selection, copiedCharCount, onPress, onDrag, onRelease, clear}`.
- `src/tui/components/scrollback.tsx` — accepts a `selection: SelectionRange | null` prop and renders inverse-highlighted chunks.
- `src/tui/components/footer.tsx` — accepts an optional `status` prop
  ("Copied 42 chars") and shows it instead of the idle hint when present.
- `src/tui/app.tsx`:
  - Remove `useMouseWheelScroll` (the failing stdin hook).
  - Enable mouse tracking via a `useEffect`.
  - Wire `useMouse` to dispatch wheel → scrollOffset and
    press/drag/release → selection.
  - Keep a `scrollbackLinesRef` pointing at the last rendered lines,
    updated by Scrollback via a small callback prop so the selection
    commit can extract text.
  - Clear selection on any submit / message append / scroll keypress.
  - Pass `selection` to Scrollback and `copiedFlash` to Footer.
- `src/cli.tsx` — no change.

Not touched:

- Shell, command catalog, markdown renderer, message reducer.

## Testing

- `tests/tui/use-mouse.test.ts`: parser cases for wheel up / down,
  press, drag, release, ignored sequences.
- `tests/tui/use-selection.test.ts`: reducer lifecycle (anchor → focus
  → release → cleared on message append), OSC 52 output format.
- `tests/tui/scrollback.test.tsx`: existing cases unchanged. New case:
  given a single-line selection, the inverse chunk appears in the
  frame. Given a multi-line selection spanning three lines, the first
  has a tail-inverse, the middle is fully inverse, the last has a
  head-inverse.
- `tests/tui/app.test.tsx`: simulate a synthetic mouse press + drag +
  release via `stdin.write` with fabricated SGR sequences; assert the
  footer shows "Copied N chars" and the selection reducer dispatched
  through the correct lifecycle.

Non-automated verification:

- `npm run dev` in iTerm2: scroll wheel scrolls chat, input stays
  pinned. Click-drag highlights across messages. Release: flash shows,
  `Cmd+V` in another app pastes the selection.
- Same run inside tmux (with `set -g mouse on`).
- VS Code integrated terminal: wheel + click-drag still dispatch;
  clipboard via OSC 52 may be blocked — note in README, not in code.

## Out of scope (documented for the README follow-up)

- Native terminal selection is disabled while the TUI is running.
- `Cmd+f` / tmux search don't see the conversation while alt-screen is
  active.
- Shift-arrow selection, word/line select, and URL click come later.

## Risks

- **Ink parser strips `\x1b[` before delivering input.** The parser may
  also fragment sequences if a chunk boundary lands mid-escape. The
  regex is greedy-global and tolerates multiple fragments in a single
  `input` string. A fragment split across two `useInput` calls would be
  lost; in practice this hasn't been observed because SGR sequences are
  short and TTY drivers flush them intact.
- **OSC 52 payload size limits.** Some terminals cap the clipboard
  payload at ~100 KB. We slice the selection to 64 KB before encoding
  and note the truncation in the flash ("Copied 65536 chars (truncated)").
- **Alt-screen + tmux integration mode** (`tmux -CC`) is broken as
  documented by Claude Code. We inherit the same limitation. Note in
  README.
