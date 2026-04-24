# Ink TUI Design — 2026-04-20

## Goal

Replace the plain readline REPL in `src/terminal/repl.ts` with a React Ink
based TUI that feels like an agentic chat (Claude Code / Codex). The new TUI
must:

- render GM replies as markdown
- show contextual slash-command suggestions when the input begins with `/`
- present active campaign, session, system module, and play mode in a header
- accept multi-line player prose (Shift+Enter / Alt+Enter newline, Enter submit)
- look professional enough to be the default interface

The product shape of the shell does not change. The shell remains the source
of truth; the TUI is a view layer that calls `shell.handleInput` and renders
the result.

## Decisions

| # | Decision | Choice |
|---|----------|--------|
| 1 | Ship model | **Replace** the readline REPL. `npm run dev` launches the Ink app. |
| 2 | Streaming | **No streaming** in v1. Spinner + full reply on resolve. |
| 3 | Slash suggestions | **Contextual** — filtered by current shell phase. |
| 4 | Layout | Full app chrome — header + scrollback + input + footer. |
| 5 | Transcript on resume | **Empty scrollback** + resume opening only. No event-log replay. |
| 6 | Input | **Multi-line** with Enter submit, Shift/Alt+Enter newline. |
| — | Library stack | `ink` + `react` + `@inkjs/ui` + `marked` + `marked-terminal`; bespoke input, popup, header, footer. |

## Architecture

The Ink app lives in `src/tui/` and consumes the existing `createCliShell`
via its string-in / string-out contract. No domain code moves.

```
src/cli.tsx                    // render(<App shell={createCliShell(env)}/>)
src/app/
  command-catalog.ts           // phase → CommandSuggestion[] catalog (shell-adjacent)
src/tui/
  app.tsx                      // root layout, state; derives popup state inline
                               //   from shell.getAvailableCommands() + current input
  components/
    header.tsx                 // app name, campaign/session/system, phase
    scrollback.tsx             // Static list of Message nodes + pending slot
    message.tsx                // user/gm/system bubble
    input-box.tsx              // multi-line input, owns useInput
    suggestion-popup.tsx       // contextual slash completions (calls filterCommands)
    footer.tsx                 // hints or thinking spinner
  hooks/
    use-messages.ts            // reducer: append / replaceLast
    use-submit.ts              // shell.handleInput + pending state
  markdown/
    render.ts                  // marked + marked-terminal → ANSI
  text.ts                      // shared string constants (e.g. THINKING_LABEL)
src/terminal/                  // deleted
```

The catalog lives under `src/app/` rather than `src/tui/` because the
shell is the authority for what commands are valid per phase — the TUI
consumes it via `shell.getAvailableCommands()`. There is no separate
`use-suggestions` hook; popup state is derived inline in `App`.

`tsconfig.json` gains `"jsx": "react-jsx"` and `"jsxImportSource": "react"`.
No build step; `tsx` handles TSX at dev time.

## Shell contract additions

`createCliShell` gains two read-only view methods plus a dispose hook.
`handleInput` and `getWelcomeMessage` signatures are unchanged, so every
existing `tests/app/*.test.ts` remains valid.

```ts
type Phase =
  | 'idle'
  | 'campaign_create:system'
  | 'campaign_create:name'
  | 'campaign_create:play_mode'
  | 'campaign_create:character'
  | 'session';

type ShellViewState = {
  phase: Phase;
  activeCampaign?: { id: string; name: string };
  activeSession?:  { id: string; title: string };
  systemModule?:   { id: string; version: string };
  playMode?:       PlayMode;
  onboardingStep?: string;
};

type CommandSuggestion = {
  name: string;      // e.g. 'campaign resume'
  summary: string;   // one-liner
  argsHint?: string; // e.g. '<campaign-id>'
};

interface CliShell {
  getWelcomeMessage(): string;
  getState(): ShellViewState;
  getAvailableCommands(): CommandSuggestion[];
  handleInput(input: string): Promise<{ output: string }>;
  dispose(): void;
}
```

The command catalog used by `getAvailableCommands` is a static phase-keyed
table in the shell module (presentation-adjacent but keeps the authority in
one place).

## Layout

Three vertical regions via Ink `<Box flexDirection="column">`:

```
┌───────────────────────────────────────────────────────────────┐
│ codex-dm · Moonshadow Keep · Session 3 · dnd5e-basic@1.0.0    │  header
│ play=mixed · phase=session                                     │
├───────────────────────────────────────────────────────────────┤
│   you  ▸ I sneak toward the altar, ears open.                 │
│   GM   ▸ The candles bend without wind. **Roll Perception**. │  scrollback
│   you  ▸ /rules cover                                          │
│   sys  ▸ Cover grants +2 AC (half) or +5 AC (three-quarters).│
├───────────────────────────────────────────────────────────────┤
│ /ca                                                            │
│ ┌ suggestions ─────────────────────────────────────────────┐  │
│ │ ▸ /campaign list        show saved campaigns             │  │  popup (when /)
│ │   /campaign create      start guided onboarding          │  │
│ │   /campaign resume <id> reconnect to campaign            │  │
│ └──────────────────────────────────────────────────────────┘  │
│ ┌──────────────────────────────────────────────────────────┐  │  input
│ │ > _                                                      │  │
│ └──────────────────────────────────────────────────────────┘  │
│ ⠋ thinking…   enter submit · shift+enter newline · ctrl+c exit│  footer
└───────────────────────────────────────────────────────────────┘
```

- Scrollback uses Ink `<Static>` for finalized messages (no re-render churn)
  with one live `<Box>` slot below for the pending placeholder.
- Message roles — `user`, `gm` (markdown), `system` (plain + dim; covers
  command output, errors, welcome). Role drives color only.
- Popup floats directly above the input when input begins with `/` and the
  cursor is on line 1.
- Footer toggles between idle hint line and `⠋ thinking…` spinner from
  `@inkjs/ui`.

## Message model

```ts
type Message =
  | { id: string; role: 'user';   text: string }
  | { id: string; role: 'gm';     text: string }
  | { id: string; role: 'system'; text: string };
```

- On submit: append `user` immediately; await `shell.handleInput`.
- On resolve: role is `gm` iff `phase === 'session'`, else `system`.
- On reject: append `system` with `Error: <message>` in red.
- IDs are `crypto.randomUUID()`. Reducer supports `append` and
  `replaceLast` (the latter unused in v1 but future-proofs streaming).

## Markdown pipeline

`src/tui/markdown/render.ts` pipes the GM text through `marked` with
`marked-terminal`:

- options: `{ width: process.stdout.columns - 6, reflowText: true, emoji: false }`
- messages > 8 KB truncated with `… (truncated)` suffix to guard against
  pathological render cost
- output is a single ANSI string embedded in `<Text>`; Ink passes ANSI through
- code fences keep a dim language label as a prefix line; no syntax
  highlighting in v1

## Slash suggestion UX

- **Trigger.** Popup visible iff first non-whitespace char of input is `/`
  and cursor is on the first line.
- **Source.** `shell.getAvailableCommands()`, memoized on `phase`.
- **Filtering.** Prefix match on `name`; sorted; cap 8 rows; false paths like
  `/tmp/foo.txt` are permitted — popup simply hides when no matches.
- **Keys (popup owns):** `↑/↓` wrap-move, `Tab`/`Enter` complete to
  `/<name> `, `Esc` dismiss (input preserved). All other keys flow to the
  input.

## Multi-line input

Bespoke `<InputBox>` component on top of `useInput` with local state
`{ lines: string[], row: number, col: number }`:

- cursor rendered as `█` inside the current line (Ink has no native cursor)
- Printable → insert; `Backspace`, `Delete`, arrows, `Home`, `End` behave
  naturally across the line array
- `Enter` submits `lines.join('\n')`
- `Shift+Enter` *or* `Alt+Enter` insert newline (accept both; terminal
  emulators differ on which escape they send)
- `Ctrl+U` clears input; `Ctrl+C` handled per Lifecycle section
- Height grows from 1 to 8 lines; beyond that the input scrolls internally
- Paste bursts from stdin are handled by inserting the full chunk, embedded
  newlines included
- Popup arbitration: when popup is open, arrows/Tab/Enter/Esc belong to the
  popup, everything else flows to the input

## Lifecycle, errors, exit

- **Startup.** `src/cli.ts` loads env, builds the shell, renders `<App/>`.
  First mount effect appends the welcome message as a `system` bubble.
- **Submit.**
  1. Enter pressed.
  2. Empty / whitespace → no-op.
  3. `'/quit'` → `app.exit()`, no shell call.
  4. Otherwise: append user, `pending=true`, call `shell.handleInput`.
  5. Resolve → append reply (role from phase), clear pending.
  6. Reject → append system error, clear pending; shell stays usable.
- **Cancellation.** Ctrl+C while pending asks to confirm (`press Ctrl+C again
  to force exit`); second press exits. When idle, Ctrl+C exits immediately.
  We do not cancel in-flight shell promises — the Codex SDK call is not
  cancel-safe.
- **Resize.** Ink auto-rerenders on SIGWINCH; markdown renderer reads
  `process.stdout.columns` each render.
- **Non-TTY.** If `process.stdin.isTTY !== true`, `cli.ts` prints
  `codex-dm TUI requires a TTY` and exits 1. Scripted flows keep using the
  shell API directly.
- **Exit.** After `app.waitUntilExit()`, call `shell.dispose()` to close
  SQLite.

## Testing

- **Unit.**
  - `markdown/render.test.ts` — golden ANSI for headings, lists, code
    fences, inline emphasis, truncation guard.
  - `commands.test.ts` — the phase→commands table matches commands listed
    in `README.md` (parsed at test time) so docs and UI cannot drift.
  - `hooks/use-messages.test.ts` — reducer behavior.
- **Component (`ink-testing-library`).** With a stub shell:
  - welcome renders on mount
  - typing `/ca` surfaces the three `/campaign …` entries
  - Tab completes to `/campaign `
  - Esc hides popup, preserves input
  - `/quit` unmounts
  - Shift+Enter produces a second line; Enter submits joined text
  - pending spinner toggles around a delayed resolve
  - error path renders red `Error: …`
- **Shell.** New `tests/app/shell-view-state.test.ts` drives onboarding and
  session end-to-end and asserts `getState().phase` transitions plus
  `getAvailableCommands()` only returns phase-valid commands.
- **Hand verification.** `npm run dev` on a fresh
  `CODEX_DM_DATA_DIR` — welcome → `/campaign create` full flow → first GM
  reply rendered as markdown → `/quit`. Terminal resize while idle and
  mid-reply; no corruption expected.

## Dependencies

- **runtime (actual install).** `ink@^7`, `react@^19`, `@inkjs/ui`, `marked`,
  `marked-terminal`. Ink 7 does **not** expose `useCursor` or `usePaste`;
  `InputBox` draws a `█` overlay cursor and parses paste bursts inside its
  existing `useInput` callback instead.
- **dev.** `@types/react@^19`, `ink-testing-library`.
- **tsconfig.** add `"jsx": "react-jsx"` and `"jsxImportSource": "react"`.
- **scripts.** unchanged. `npm run dev` still runs `tsx src/cli.tsx`.

## Out of scope (follow-ups)

- Streaming GM output (requires shell + `runNarration` contract change).
- Event-log transcript replay on resume.
- Syntax highlighting inside code fences (`cli-highlight`).
- Mouse / scroll-wheel scrollback navigation.
