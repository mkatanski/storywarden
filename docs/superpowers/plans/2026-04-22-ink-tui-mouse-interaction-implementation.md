# Ink TUI Mouse Interaction Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Deliver Claude-Code-parity mouse behavior in the codex-dm Ink TUI: mouse wheel scrolls the chat, click-drag selects text with an inverse-video highlight, mouse release copies the selection to the clipboard via OSC 52.

**Architecture:** Move all mouse handling inside Ink's `useInput` (single source, no raced `process.stdin` listener). A pure SGR parser turns input fragments into typed MouseEvents. Scroll state consumes wheel events. Selection state consumes press/drag/release, renders highlighting into Scrollback, and on release emits an OSC 52 clipboard sequence plus a "Copied N chars" footer flash.

**Tech stack:** Ink 7, React 19, Node 22 (TTY + `process.stdout.write` for escape sequences). No new dependencies.

**Design reference:** `docs/superpowers/specs/2026-04-22-ink-tui-mouse-interaction-design.md`.

**Working directory:** this worktree at `.worktrees/ink-tui` on branch `feature/ink-tui`. All commands run from there.

**Verification commands:**
- `npm run check` — type check.
- `npm test` — full vitest suite; current baseline is 422/422.

---

## Phase 0 — Remove the broken listener

### Task 1: Delete the stdin-based mouse listener

**Files:**
- Modify: `src/tui/app.tsx`

**Step 1: Read `src/tui/app.tsx` and locate the `useMouseWheelScroll` hook and its `useEffect` that writes `\x1b[?1000h\x1b[?1006h`. Also the `MOUSE_SGR_PATTERN` constant and the `process.stdin.on('data', handler)` listener.**

**Step 2: Remove the entire `useMouseWheelScroll` function, the `MOUSE_SGR_PATTERN` constant, and the call site `useMouseWheelScroll(viewportHeight, setScrollOffset);` inside `App`.**

Leave the keyboard scroll `useInput` block intact — that is unrelated.

**Step 3: Verify compile.**

Run: `npm run check`
Expected: exit 0.

**Step 4: Run the suite.**

Run: `npm test`
Expected: 422/422 passing. (Mouse wheel scroll is temporarily gone — that's fine, we're rebuilding it below.)

**Step 5: Commit.**

```bash
git add src/tui/app.tsx
git commit -m "refactor(tui): remove raced stdin mouse listener"
```

---

## Phase 1 — SGR parser

### Task 2: Failing parser test

**Files:**
- Create: `tests/tui/parse-mouse.test.ts`

**Step 1: Write the tests.**

```ts
import {describe, expect, it} from 'vitest';
import {parseMouseEvents} from '../../src/tui/mouse/parse.js';

describe('parseMouseEvents', () => {
  it('returns an empty array for input with no SGR mouse sequence', () => {
    expect(parseMouseEvents('hello')).toEqual([]);
    expect(parseMouseEvents('')).toEqual([]);
  });

  it('parses wheel-up as kind=wheel-up with 0-indexed coords', () => {
    expect(parseMouseEvents('[<64;12;5M')).toEqual([
      {kind: 'wheel-up', x: 11, y: 4}
    ]);
  });

  it('parses wheel-down as kind=wheel-down', () => {
    expect(parseMouseEvents('[<65;3;9M')).toEqual([
      {kind: 'wheel-down', x: 2, y: 8}
    ]);
  });

  it('parses left press, drag, and release for button 0', () => {
    expect(parseMouseEvents('[<0;10;20M')).toEqual([
      {kind: 'press', button: 'left', x: 9, y: 19}
    ]);
    expect(parseMouseEvents('[<32;11;20M')).toEqual([
      {kind: 'drag', button: 'left', x: 10, y: 19}
    ]);
    expect(parseMouseEvents('[<0;11;20m')).toEqual([
      {kind: 'release', x: 10, y: 19}
    ]);
  });

  it('parses middle (1) and right (2) press events', () => {
    expect(parseMouseEvents('[<1;5;5M')).toEqual([
      {kind: 'press', button: 'middle', x: 4, y: 4}
    ]);
    expect(parseMouseEvents('[<2;5;5M')).toEqual([
      {kind: 'press', button: 'right', x: 4, y: 4}
    ]);
  });

  it('extracts multiple consecutive sequences from one input', () => {
    const out = parseMouseEvents('[<64;1;1M[<65;2;2M[<0;3;3M');
    expect(out).toHaveLength(3);
    expect(out[0]?.kind).toBe('wheel-up');
    expect(out[1]?.kind).toBe('wheel-down');
    expect(out[2]?.kind).toBe('press');
  });

  it('tolerates a leading escape byte if Ink ever passes it through', () => {
    expect(parseMouseEvents('\u001b[<64;1;1M')).toEqual([
      {kind: 'wheel-up', x: 0, y: 0}
    ]);
  });
});
```

**Step 2: Run, confirm failure.**

Run: `./node_modules/.bin/vitest run tests/tui/parse-mouse.test.ts`
Expected: FAIL — module `../../src/tui/mouse/parse.js` not found.

**Step 3: Commit.**

```bash
git add tests/tui/parse-mouse.test.ts
git commit -m "test: mouse SGR parser spec (failing)"
```

---

### Task 3: Implement the parser

**Files:**
- Create: `src/tui/mouse/parse.ts`

**Step 1: Write the module.**

```ts
export type MouseButton = 'left' | 'middle' | 'right';

export type MouseEvent =
  | {kind: 'wheel-up';   x: number; y: number}
  | {kind: 'wheel-down'; x: number; y: number}
  | {kind: 'press';      button: MouseButton; x: number; y: number}
  | {kind: 'drag';       button: MouseButton; x: number; y: number}
  | {kind: 'release';    x: number; y: number};

const SGR_PATTERN = /\u001b?\[<(\d+);(\d+);(\d+)([Mm])/g;

const BUTTON_BY_LOW_BITS: Record<number, MouseButton> = {
  0: 'left',
  1: 'middle',
  2: 'right',
};

export function parseMouseEvents(input: string): MouseEvent[] {
  if (input.length === 0) return [];
  const events: MouseEvent[] = [];
  for (const match of input.matchAll(SGR_PATTERN)) {
    const code = Number.parseInt(match[1] ?? '', 10);
    const x = Number.parseInt(match[2] ?? '', 10) - 1;
    const y = Number.parseInt(match[3] ?? '', 10) - 1;
    const isPress = match[4] === 'M';

    if (Number.isNaN(code) || Number.isNaN(x) || Number.isNaN(y)) continue;

    if (code === 64) {
      events.push({kind: 'wheel-up', x, y});
      continue;
    }
    if (code === 65) {
      events.push({kind: 'wheel-down', x, y});
      continue;
    }

    const hasMotion = (code & 32) !== 0;
    const button = BUTTON_BY_LOW_BITS[code & 0b11];
    if (!button) continue;

    if (!isPress) {
      events.push({kind: 'release', x, y});
      continue;
    }
    events.push({kind: hasMotion ? 'drag' : 'press', button, x, y});
  }
  return events;
}
```

**Step 2: Run tests.**

Run: `./node_modules/.bin/vitest run tests/tui/parse-mouse.test.ts`
Expected: PASS (7/7).

**Step 3: Commit.**

```bash
git add src/tui/mouse/parse.ts
git commit -m "feat(tui): SGR mouse sequence parser"
```

---

## Phase 2 — `useMouse` hook

### Task 4: Failing `useMouse` hook test

**Files:**
- Create: `tests/tui/use-mouse.test.tsx`

**Step 1: Write the test.**

```tsx
import React from 'react';
import {render} from 'ink-testing-library';
import {describe, expect, it, vi} from 'vitest';
import {Text} from 'ink';
import {useMouse} from '../../src/tui/hooks/use-mouse.js';

function Harness({onEvent}: {onEvent: ReturnType<typeof vi.fn>}) {
  useMouse(onEvent);
  return <Text>ready</Text>;
}

const tick = () => new Promise((r) => setImmediate(r));

describe('useMouse', () => {
  it('dispatches parsed events from Ink input bursts', async () => {
    const onEvent = vi.fn();
    const {stdin} = render(<Harness onEvent={onEvent} />);
    await tick();
    stdin.write('[<64;10;5M');
    await tick();
    expect(onEvent).toHaveBeenCalledWith({kind: 'wheel-up', x: 9, y: 4});
  });

  it('ignores non-mouse input', async () => {
    const onEvent = vi.fn();
    const {stdin} = render(<Harness onEvent={onEvent} />);
    await tick();
    stdin.write('hello');
    await tick();
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('dispatches press → drag → release in order', async () => {
    const onEvent = vi.fn();
    const {stdin} = render(<Harness onEvent={onEvent} />);
    await tick();
    stdin.write('[<0;5;5M');
    await tick();
    stdin.write('[<32;6;5M');
    await tick();
    stdin.write('[<0;6;5m');
    await tick();
    const kinds = onEvent.mock.calls.map((c) => c[0].kind);
    expect(kinds).toEqual(['press', 'drag', 'release']);
  });
});
```

**Step 2: Run, confirm failure.**

Run: `./node_modules/.bin/vitest run tests/tui/use-mouse.test.tsx`
Expected: FAIL — module `../../src/tui/hooks/use-mouse.js` not found.

**Step 3: Commit.**

```bash
git add tests/tui/use-mouse.test.tsx
git commit -m "test: useMouse hook spec (failing)"
```

---

### Task 5: Implement `useMouse`

**Files:**
- Create: `src/tui/hooks/use-mouse.ts`

**Step 1: Write the hook.**

```ts
import {useInput} from 'ink';
import {parseMouseEvents, type MouseEvent} from '../mouse/parse.js';

export function useMouse(onEvent: (event: MouseEvent) => void): void {
  useInput((input) => {
    if (input.length === 0) return;
    const events = parseMouseEvents(input);
    for (const event of events) {
      onEvent(event);
    }
  });
}
```

**Step 2: Run tests.**

Run: `./node_modules/.bin/vitest run tests/tui/use-mouse.test.tsx`
Expected: PASS (3/3).

**Step 3: Commit.**

```bash
git add src/tui/hooks/use-mouse.ts
git commit -m "feat(tui): useMouse hook atop Ink useInput"
```

---

## Phase 3 — OSC 52 clipboard emitter

### Task 6: Failing OSC 52 test

**Files:**
- Create: `tests/tui/osc52.test.ts`

**Step 1: Write the test.**

```ts
import {describe, expect, it} from 'vitest';
import {buildOsc52} from '../../src/tui/mouse/osc52.js';

describe('buildOsc52', () => {
  it('wraps base64 of UTF-8 text in the OSC 52 sequence', () => {
    const out = buildOsc52('hi');
    expect(out).toBe(`\u001b]52;c;${Buffer.from('hi', 'utf8').toString('base64')}\u0007`);
  });

  it('truncates payloads above the 64 KB limit', () => {
    const huge = 'x'.repeat(100_000);
    const out = buildOsc52(huge);
    // Decoded payload should be exactly 64 * 1024 bytes.
    const match = out.match(/\u001b]52;c;([^\u0007]*)\u0007/);
    expect(match).not.toBeNull();
    const decoded = Buffer.from(match![1]!, 'base64').toString('utf8');
    expect(decoded.length).toBe(64 * 1024);
    expect(decoded).toBe('x'.repeat(64 * 1024));
  });
});
```

**Step 2: Run, confirm failure.**

Run: `./node_modules/.bin/vitest run tests/tui/osc52.test.ts`
Expected: FAIL — module missing.

**Step 3: Commit.**

```bash
git add tests/tui/osc52.test.ts
git commit -m "test: OSC 52 clipboard payload spec (failing)"
```

---

### Task 7: Implement the OSC 52 builder

**Files:**
- Create: `src/tui/mouse/osc52.ts`

**Step 1: Write the module.**

```ts
const MAX_BYTES = 64 * 1024;

export function buildOsc52(text: string): string {
  let payload = text;
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.byteLength > MAX_BYTES) {
    payload = buffer.subarray(0, MAX_BYTES).toString('utf8');
    // Drop trailing replacement char if the slice split a multi-byte sequence.
    if (payload.endsWith('\uFFFD')) {
      payload = payload.slice(0, -1);
    }
  }
  const base64 = Buffer.from(payload, 'utf8').toString('base64');
  return `\u001b]52;c;${base64}\u0007`;
}
```

**Step 2: Run tests.**

Run: `./node_modules/.bin/vitest run tests/tui/osc52.test.ts`
Expected: PASS (2/2).

**Step 3: Commit.**

```bash
git add src/tui/mouse/osc52.ts
git commit -m "feat(tui): OSC 52 clipboard payload builder"
```

---

## Phase 4 — Selection extraction

The selection state needs to turn `(line, col)` ranges into plain text. Scrollback flattens messages into `Line[]`, where each line has a string body under `key: '<messageId>-<row>'`. Extraction reads a parallel `string[]` shadow of the body text and slices it.

### Task 8: Expose plain-body lines alongside rendered lines in Scrollback

**Files:**
- Modify: `src/tui/components/scrollback.tsx`

**Step 1: Read the current `messageToLines` return shape. It returns `{key, node}[]`. Add a third field `text: string` that carries the plain (ANSI-stripped for GM) body of that rendered line — "" for spacer lines.**

**Step 2: Export a helper `buildScrollbackLines(messages, bodyWidth): {key; node; text}[]` that builds the same data the `<Scrollback>` uses, without rendering. `<Scrollback>` internally calls this.**

The ANSI-strip is a single regex: `/\u001b\[[0-9;]*m/g`. Strip before setting `text`.

**Step 3: Verify the existing `tests/tui/scrollback.test.tsx` still passes.**

Run: `./node_modules/.bin/vitest run tests/tui/scrollback.test.tsx`
Expected: PASS (3/3).

**Step 4: Commit.**

```bash
git add src/tui/components/scrollback.tsx
git commit -m "refactor(tui): expose plain-text shadow lines from Scrollback"
```

---

### Task 9: Failing selection-extract test

**Files:**
- Create: `tests/tui/extract-selection.test.ts`

**Step 1: Write the test.**

```ts
import {describe, expect, it} from 'vitest';
import {extractSelection} from '../../src/tui/mouse/extract-selection.js';

const LINES = ['alpha', 'bravo', 'charlie', 'delta'];

describe('extractSelection', () => {
  it('returns a single-line slice when start and end share a line', () => {
    const out = extractSelection(LINES, {line: 1, col: 1}, {line: 1, col: 4});
    expect(out).toBe('rav');
  });

  it('joins multiple lines with \\n', () => {
    const out = extractSelection(LINES, {line: 0, col: 2}, {line: 2, col: 3});
    expect(out).toBe('pha\nbravo\ncha');
  });

  it('normalizes a reversed range so end-before-start still works', () => {
    const out = extractSelection(LINES, {line: 2, col: 3}, {line: 0, col: 2});
    expect(out).toBe('pha\nbravo\ncha');
  });

  it('clamps columns that exceed the line length', () => {
    const out = extractSelection(LINES, {line: 0, col: 0}, {line: 0, col: 99});
    expect(out).toBe('alpha');
  });

  it('returns an empty string for a degenerate range', () => {
    expect(extractSelection(LINES, {line: 1, col: 3}, {line: 1, col: 3})).toBe('');
  });
});
```

**Step 2: Run, confirm failure.**

Run: `./node_modules/.bin/vitest run tests/tui/extract-selection.test.ts`
Expected: FAIL — module missing.

**Step 3: Commit.**

```bash
git add tests/tui/extract-selection.test.ts
git commit -m "test: selection text extraction spec (failing)"
```

---

### Task 10: Implement `extractSelection`

**Files:**
- Create: `src/tui/mouse/extract-selection.ts`

**Step 1: Write the module.**

```ts
export type SelectionAnchor = {line: number; col: number};

export function extractSelection(
  lines: string[],
  a: SelectionAnchor,
  b: SelectionAnchor,
): string {
  if (lines.length === 0) return '';
  const [start, end] =
    a.line < b.line || (a.line === b.line && a.col <= b.col) ? [a, b] : [b, a];

  if (start.line === end.line) {
    const text = lines[start.line] ?? '';
    return text.slice(start.col, Math.min(end.col, text.length));
  }

  const out: string[] = [];
  const firstLine = lines[start.line] ?? '';
  out.push(firstLine.slice(start.col));
  for (let i = start.line + 1; i < end.line && i < lines.length; i++) {
    out.push(lines[i] ?? '');
  }
  const lastLine = lines[end.line] ?? '';
  out.push(lastLine.slice(0, Math.min(end.col, lastLine.length)));
  return out.join('\n');
}
```

**Step 2: Run tests.**

Run: `./node_modules/.bin/vitest run tests/tui/extract-selection.test.ts`
Expected: PASS (5/5).

**Step 3: Commit.**

```bash
git add src/tui/mouse/extract-selection.ts
git commit -m "feat(tui): selection text extraction"
```

---

## Phase 5 — Selection state reducer

### Task 11: Failing reducer test

**Files:**
- Create: `tests/tui/selection-reducer.test.ts`

**Step 1: Write the test.**

```ts
import {describe, expect, it} from 'vitest';
import {
  selectionReducer,
  type SelectionState,
} from '../../src/tui/hooks/use-selection.js';

const EMPTY: SelectionState = {selection: null, copiedCharCount: null};

describe('selectionReducer', () => {
  it('press sets an anchor and focus at the cell', () => {
    const next = selectionReducer(EMPTY, {
      type: 'press',
      line: 3,
      col: 4,
    });
    expect(next.selection).toEqual({
      anchor: {line: 3, col: 4},
      focus: {line: 3, col: 4},
      active: true,
    });
  });

  it('drag moves only the focus', () => {
    const after = selectionReducer(
      selectionReducer(EMPTY, {type: 'press', line: 1, col: 1}),
      {type: 'drag', line: 2, col: 5},
    );
    expect(after.selection).toEqual({
      anchor: {line: 1, col: 1},
      focus: {line: 2, col: 5},
      active: true,
    });
  });

  it('release flips active to false, keeps anchor/focus', () => {
    const s1 = selectionReducer(EMPTY, {type: 'press', line: 0, col: 0});
    const s2 = selectionReducer(s1, {type: 'drag', line: 0, col: 3});
    const s3 = selectionReducer(s2, {type: 'release'});
    expect(s3.selection).toEqual({
      anchor: {line: 0, col: 0},
      focus: {line: 0, col: 3},
      active: false,
    });
  });

  it('copied sets copiedCharCount and clears the selection', () => {
    const s1 = selectionReducer(EMPTY, {type: 'press', line: 0, col: 0});
    const s2 = selectionReducer(s1, {type: 'copied', count: 12});
    expect(s2.selection).toBeNull();
    expect(s2.copiedCharCount).toBe(12);
  });

  it('clear resets selection and copiedCharCount', () => {
    const s1 = selectionReducer(EMPTY, {type: 'press', line: 0, col: 0});
    const s2 = selectionReducer(s1, {type: 'clear'});
    expect(s2).toEqual(EMPTY);
  });
});
```

**Step 2: Run, confirm failure.**

Run: `./node_modules/.bin/vitest run tests/tui/selection-reducer.test.ts`
Expected: FAIL — module missing.

**Step 3: Commit.**

```bash
git add tests/tui/selection-reducer.test.ts
git commit -m "test: selection reducer spec (failing)"
```

---

### Task 12: Implement the reducer and hook

**Files:**
- Create: `src/tui/hooks/use-selection.ts`

**Step 1: Write the module.**

```ts
import {useReducer} from 'react';

export type SelectionAnchor = {line: number; col: number};

export type Selection = {
  anchor: SelectionAnchor;
  focus: SelectionAnchor;
  active: boolean;
};

export type SelectionState = {
  selection: Selection | null;
  copiedCharCount: number | null;
};

export type SelectionAction =
  | {type: 'press'; line: number; col: number}
  | {type: 'drag';  line: number; col: number}
  | {type: 'release'}
  | {type: 'copied'; count: number}
  | {type: 'clear'};

export function selectionReducer(
  state: SelectionState,
  action: SelectionAction,
): SelectionState {
  switch (action.type) {
    case 'press':
      return {
        ...state,
        selection: {
          anchor: {line: action.line, col: action.col},
          focus:  {line: action.line, col: action.col},
          active: true,
        },
      };
    case 'drag': {
      if (!state.selection) return state;
      return {
        ...state,
        selection: {
          ...state.selection,
          focus: {line: action.line, col: action.col},
          active: true,
        },
      };
    }
    case 'release': {
      if (!state.selection) return state;
      return {
        ...state,
        selection: {...state.selection, active: false},
      };
    }
    case 'copied':
      return {selection: null, copiedCharCount: action.count};
    case 'clear':
      return {selection: null, copiedCharCount: null};
    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

export function useSelection() {
  return useReducer(selectionReducer, {selection: null, copiedCharCount: null});
}
```

**Step 2: Run tests.**

Run: `./node_modules/.bin/vitest run tests/tui/selection-reducer.test.ts`
Expected: PASS (5/5).

**Step 3: Commit.**

```bash
git add src/tui/hooks/use-selection.ts
git commit -m "feat(tui): selection state reducer and hook"
```

---

## Phase 6 — Scrollback highlight rendering

### Task 13: Failing highlight test

**Files:**
- Modify: `tests/tui/scrollback.test.tsx`

**Step 1: Add a test that renders Scrollback with a non-null selection spanning the second line of a user message and asserts the frame contains an inverse ANSI sequence wrapping the selected slice.**

Inverse ANSI escape is `\u001b[7m ... \u001b[27m`. In an Ink rendered frame (monochrome, non-TTY), Ink still emits these bytes.

```tsx
it('renders an inverse-video slice over the selected region', () => {
  const messages: Message[] = [
    {id: 'm0', role: 'user', text: 'hello world'}
  ];
  const {lastFrame} = render(
    <Scrollback
      messages={messages}
      pending={null}
      scrollOffset={0}
      viewportHeight={5}
      viewportWidth={40}
      selection={{anchor: {line: 0, col: 6}, focus: {line: 0, col: 11}, active: false}}
    />
  );
  const frame = lastFrame() ?? '';
  expect(frame).toMatch(/\u001b\[7mworld\u001b\[27m/);
});
```

Update the imports to include `Selection` from `use-selection.js` if needed.

**Step 2: Run, confirm failure.**

Run: `./node_modules/.bin/vitest run tests/tui/scrollback.test.tsx`
Expected: FAIL on the new case (Scrollback has no `selection` prop yet).

**Step 3: Commit.**

```bash
git add tests/tui/scrollback.test.tsx
git commit -m "test: scrollback renders selection highlight (failing)"
```

---

### Task 14: Add `selection` prop to Scrollback and render split chunks

**Files:**
- Modify: `src/tui/components/scrollback.tsx`

**Step 1: Extend `Props` with `selection?: Selection | null`.**

Import `Selection` from `../hooks/use-selection.js`.

**Step 2: Implement per-line chunk splitting.**

Inside the mapping that currently produces one `<Text>` per body line, consult the selection. Let `lineIndex` be the index within the flattened body lines (spacer lines are NOT selectable). If the selection covers `lineIndex`:

- Compute `selStart` and `selEnd` cols for this line after normalizing the range.
- Render the row as three `<Text>` chunks: `text.slice(0, selStart)`, `<Text inverse>text.slice(selStart, selEnd)</Text>`, `text.slice(selEnd)`.
- For GM rows, strip ANSI from the inverse slice only (other slices keep their original ANSI body).

Use a helper: `computeLineHighlight(lineIndex, lineText, selection): {pre: string; selected: string; post: string} | null`.

**Step 3: Run all scrollback tests.**

Run: `./node_modules/.bin/vitest run tests/tui/scrollback.test.tsx`
Expected: PASS (4/4).

**Step 4: Run the broader test suite as a regression check.**

Run: `npm test`
Expected: all passing.

**Step 5: Commit.**

```bash
git add src/tui/components/scrollback.tsx
git commit -m "feat(tui): render inverse-video highlight for selection range"
```

---

## Phase 7 — Footer "copied" flash

### Task 15: Failing footer-status test

**Files:**
- Modify: `tests/tui/footer.test.tsx`

**Step 1: Add a test: when `status="Copied 12 chars"` is passed, the footer renders that string instead of the idle hint.**

```tsx
it('renders the status message instead of hints when status is set', () => {
  const {lastFrame} = render(<Footer pending={false} status="Copied 12 chars" />);
  const frame = lastFrame() ?? '';
  expect(frame).toContain('Copied 12 chars');
  expect(frame).not.toContain('enter submit');
});
```

**Step 2: Run, confirm failure.**

Run: `./node_modules/.bin/vitest run tests/tui/footer.test.tsx`
Expected: FAIL — `status` prop unknown.

**Step 3: Commit.**

```bash
git add tests/tui/footer.test.tsx
git commit -m "test: footer status flash (failing)"
```

---

### Task 16: Implement status prop on Footer

**Files:**
- Modify: `src/tui/components/footer.tsx`

**Step 1: Add an optional `status?: string | null` prop. Render priority:**

1. `pending` true → spinner with THINKING_LABEL (unchanged).
2. `status` non-empty → `<Text dimColor>{status}</Text>`.
3. Otherwise → existing idle hint.

**Step 2: Run tests.**

Run: `./node_modules/.bin/vitest run tests/tui/footer.test.tsx`
Expected: PASS (3/3).

**Step 3: Commit.**

```bash
git add src/tui/components/footer.tsx
git commit -m "feat(tui): footer supports transient status flash"
```

---

## Phase 8 — App integration

### Task 17: Wire mouse tracking enable/disable

**Files:**
- Modify: `src/tui/app.tsx`

**Step 1: Add a `useEffect` at the top of `App` that enables SGR button-event tracking on mount and disables on unmount.**

```tsx
useEffect(() => {
  if (!process.stdin.isTTY) return;
  const out = process.stdout;
  out.write('\u001b[?1002h\u001b[?1006h');
  return () => {
    out.write('\u001b[?1006l\u001b[?1002l');
  };
}, []);
```

**Step 2: Run `npm run check`.**

Expected: exit 0.

**Step 3: Commit.**

```bash
git add src/tui/app.tsx
git commit -m "feat(tui): enable SGR button-event mouse tracking"
```

---

### Task 18: Wire wheel scroll via useMouse

**Files:**
- Modify: `src/tui/app.tsx`

**Step 1: Inside `App`, add a `useMouse` handler.**

```tsx
useMouse((event) => {
  if (event.kind === 'wheel-up') {
    setScrollOffset((cur) => {
      const step = Math.max(1, Math.floor(viewportHeight / 4));
      const base = cur === STICKY_BOTTOM ? Number.MAX_SAFE_INTEGER : cur;
      return Math.max(0, base - step);
    });
    return;
  }
  if (event.kind === 'wheel-down') {
    setScrollOffset((cur) => {
      if (cur === STICKY_BOTTOM) return STICKY_BOTTOM;
      const step = Math.max(1, Math.floor(viewportHeight / 4));
      return cur + step;
    });
    return;
  }
  // Press/drag/release handled in the next task.
});
```

Import `useMouse` from `./hooks/use-mouse.js`.

**Step 2: Run the full suite.**

Run: `npm test`
Expected: 425+/425+ passing (422 baseline plus new tests from Phases 1–7).

**Step 3: Commit.**

```bash
git add src/tui/app.tsx
git commit -m "feat(tui): mouse wheel scroll via useMouse"
```

---

### Task 19: Selection lifecycle and OSC 52 copy

**Files:**
- Modify: `src/tui/app.tsx`

**Step 1: Add scrollback line shadow tracking.**

At the top of `App`:

```tsx
const scrollbackLinesRef = useRef<{lines: string[]; bottomBufferLine: number}>({
  lines: [],
  bottomBufferLine: 0,
});
```

Pass a new prop `onLinesComputed={(lines, bottomBufferLine) => { scrollbackLinesRef.current = {lines, bottomBufferLine}; }}` to `<Scrollback>`. Inside `Scrollback`, in a `useEffect` keyed on the computed lines, call it with the flat shadow array (body text only, spacer lines included as '') and the buffer offset of the first visible line.

**Step 2: Add selection state.**

```tsx
const [selectionState, selectionDispatch] = useSelection();
```

**Step 3: Handle press/drag/release inside the `useMouse` callback.**

Compute scrollback bounds:

```tsx
const Y_TOP = HEADER_ROWS;
const Y_BOTTOM = Y_TOP + viewportHeight;
```

For each press/drag/release, translate terminal coords to buffer coords:

```tsx
function toBufferCoord(x: number, y: number) {
  if (y < Y_TOP || y >= Y_BOTTOM) return null;
  const terminalRow = y - Y_TOP;
  const bufferLine = scrollbackLinesRef.current.bottomBufferLine + terminalRow;
  const col = Math.max(0, x - LABEL_WIDTH);
  return {line: bufferLine, col};
}
```

`LABEL_WIDTH` is 6, matching Scrollback's constant.

- `press`, `button === 'left'`: if in-bounds, `selectionDispatch({type: 'press', line, col})`.
- `drag`, `button === 'left'`: if in-bounds and active selection, `selectionDispatch({type: 'drag', line, col})`.
- `release`: if there is an active selection, extract with `extractSelection(scrollbackLinesRef.current.lines, ...)`, write OSC 52 if nonempty, dispatch `{type: 'copied', count}`.

```tsx
if (event.kind === 'release' && selectionState.selection?.active) {
  const text = extractSelection(
    scrollbackLinesRef.current.lines,
    selectionState.selection.anchor,
    selectionState.selection.focus,
  );
  if (text.length > 0) {
    process.stdout.write(buildOsc52(text));
    selectionDispatch({type: 'copied', count: text.length});
  } else {
    selectionDispatch({type: 'clear'});
  }
}
```

Import `extractSelection` and `buildOsc52`.

**Step 4: Auto-clear the flash after 1500 ms.**

```tsx
useEffect(() => {
  if (selectionState.copiedCharCount === null) return;
  const id = setTimeout(() => selectionDispatch({type: 'clear'}), 1500);
  return () => clearTimeout(id);
}, [selectionState.copiedCharCount]);
```

**Step 5: Clear selection on any scroll keypress, submit, or new message.**

Add `selectionDispatch({type: 'clear'})` at the start of:

- Each of the existing scroll handlers (`pageUp`, `pageDown`, `ctrl+home`, `ctrl+end`).
- `handleSubmit` (at the very start, before the `/quit` check).

And add an effect:

```tsx
useEffect(() => {
  selectionDispatch({type: 'clear'});
}, [messages.length]);
```

**Step 6: Pass `selection` to Scrollback and `status` to Footer.**

```tsx
<Scrollback
  ...
  selection={selectionState.selection}
  onLinesComputed={(lines, bottomBufferLine) => {
    scrollbackLinesRef.current = {lines, bottomBufferLine};
  }}
/>
...
<Footer
  pending={pending}
  status={
    selectionState.copiedCharCount !== null
      ? `Copied ${selectionState.copiedCharCount} char${selectionState.copiedCharCount === 1 ? '' : 's'}`
      : null
  }
/>
```

**Step 7: Run suite.**

Run: `npm test`
Expected: all passing.

**Step 8: Run typecheck.**

Run: `npm run check`
Expected: exit 0.

**Step 9: Commit.**

```bash
git add src/tui/app.tsx src/tui/components/scrollback.tsx
git commit -m "feat(tui): click-drag selection with OSC 52 clipboard copy"
```

---

### Task 20: App-level integration test

**Files:**
- Modify: `tests/tui/app.test.tsx`

**Step 1: Add a test that simulates a synthetic wheel-down and asserts the scrollback doesn't crash (viewport scroll is indirectly observable via rendered frame changes).**

```tsx
it('handles a synthetic mouse wheel-down via stdin', async () => {
  const shell = stubShell({phase: 'idle'});
  for (let i = 0; i < 20; i++) {
    shell.getWelcomeMessage = () => 'welcome line ' + i;
  }
  const {stdin, lastFrame} = render(<App shell={shell} />);
  await tick();
  const before = lastFrame() ?? '';
  stdin.write('[<65;5;5M');
  await tick();
  const after = lastFrame() ?? '';
  // Frame may or may not change depending on content; the assertion is
  // that the app didn't crash and typed input still works.
  stdin.write('hi');
  await tick();
  expect(lastFrame() ?? '').toContain('hi');
});
```

**Step 2: Add a test that fabricates a press + drag + release and asserts the footer renders a "Copied" message.**

```tsx
it('copies a dragged selection and flashes the footer status', async () => {
  const shell = stubShell({phase: 'idle'});
  const {stdin, lastFrame} = render(<App shell={shell} />);
  await tick();
  // Run a /debug-chat to put content on screen.
  stdin.write('/debug-chat\r');
  await tick();
  // Synthesize a drag over the scrollback region (row 2, col 6 → col 20).
  stdin.write('[<0;6;3M');
  await tick();
  stdin.write('[<32;20;3M');
  await tick();
  stdin.write('[<0;20;3m');
  await tick();
  const frame = lastFrame() ?? '';
  expect(frame).toMatch(/Copied \d+ chars?/);
});
```

Run: `./node_modules/.bin/vitest run tests/tui/app.test.tsx`
Expected: all app tests pass (new ones plus existing 9).

**Step 3: Commit.**

```bash
git add tests/tui/app.test.tsx
git commit -m "test: app-level mouse wheel and selection copy integration"
```

---

## Phase 9 — InputBox defense (sanity check)

### Task 21: Verify InputBox still rejects SGR fragments

**Files:**
- Read: `src/tui/components/input-box.tsx`
- Read: `tests/tui/input-box.test.tsx`

**Step 1: Confirm the `MOUSE_OR_CSI_FRAGMENT` regex from the earlier commit still exists and that `isPrintable` checks it. Confirm `tests/tui/input-box.test.tsx` doesn't need new cases (the filter is covered by unit tests implicitly through `useInput` tests).**

If any gap is found, add a one-line test:

```ts
it('drops SGR mouse fragments from the input buffer', async () => {
  const {stdin, lastFrame} = render(<Harness />);
  await tick();
  stdin.write('[<0;10;5M');
  await tick();
  const frame = lastFrame() ?? '';
  expect(frame).not.toMatch(/\[<|M|m/);
});
```

**Step 2: Run input-box tests.**

Run: `./node_modules/.bin/vitest run tests/tui/input-box.test.tsx`
Expected: PASS.

**Step 3: Commit if changed.**

```bash
git add src/tui/components/input-box.tsx tests/tui/input-box.test.tsx
git commit -m "test: input box drops SGR mouse fragments"
```

---

## Phase 10 — Docs & final verification

### Task 22: Update README with the new UX

**Files:**
- Modify: `README.md`

**Step 1: Replace or extend the existing "The TUI renders markdown…" paragraph with:**

> The TUI takes over the terminal with an alternate screen buffer and handles the mouse itself: the wheel scrolls the chat, click-drag highlights text across messages, and on release the selection is copied to your clipboard via OSC 52. While the TUI is running your terminal's native click-drag selection and `Cmd+f` search are suspended — `Ctrl+End` jumps back to the latest message, `Ctrl+Home` scrolls to the oldest. Inside tmux set `set -g mouse on` for wheel events to reach the TUI.

**Step 2: Commit.**

```bash
git add README.md
git commit -m "docs: describe mouse-driven scroll and selection in the TUI"
```

---

### Task 23: Full sweep

**Step 1:** `npm run check` → exit 0.
**Step 2:** `npm test` → all passing.
**Step 3:** Review the diff since base:

```bash
git log --oneline main..HEAD | head -25
git diff main...HEAD --stat | tail -20
```

**Step 4:** If anything looks wrong, file a new task and fix.

---

### Task 24: Hand verification

**This step is manual — no commands.**

Spin up `npm run dev` in a real terminal (iTerm2 first, then inside tmux if available). Verify:

1. Mouse wheel scrolls the chat. Header stays visible. Input stays at the bottom.
2. Click and drag across a few messages. Inverse highlight follows the drag.
3. Release: "Copied N chars" flashes for ~1.5 s in the footer. Paste into another app (Cmd+V): the text matches the highlighted region, including newlines between messages.
4. Type a character: selection clears. Press Enter on a slash command: selection clears.
5. `Ctrl+End` → bottom, `Ctrl+Home` → top, `PgUp`/`PgDn` → half-page. All clear any active selection.
6. Wheel up to scroll, then type a message — auto-follow resumes.
7. Terminal resize while scrolled mid-way: no crash, layout reflows.

If any step fails, open a follow-up task with the exact repro and fix before requesting review.

---

## Notes and gotchas

- **`\x1b[?1002h` not `?1003h`.** Button-event tracking gives us press/release/drag without flooding with bare-motion events.
- **Ink strips the escape byte.** That's why the parser's regex tolerates a missing leading `\u001b`.
- **OSC 52 limits.** 64 KB slice, consistent with what most terminals accept. Larger selections are silently truncated (documented in README if you want).
- **Native selection is gone while running.** Documented trade-off — this is the Claude Code model.
- **Multiple useInput listeners.** App's `useMouse`, App's scroll-key `useInput`, the popup `useInput`, and InputBox's typing `useInput` all fire on every input burst. Mouse sequences go nowhere useful in any of them except `useMouse`. Regular keys are dispatched by the right handler thanks to `isActive` and early-returns.

## Skills to invoke during execution

- `superpowers:test-driven-development` for every Phase 1–7 task.
- `superpowers:verification-before-completion` before Task 23.
- `superpowers:finishing-a-development-branch` after verification passes.
