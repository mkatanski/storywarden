# Ink TUI Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the plain readline REPL with a React Ink based TUI that renders GM replies as markdown, surfaces contextual slash-command suggestions, and supports multi-line input.

**Architecture:** Ink app lives in `src/tui/` and consumes the existing `createCliShell` via a string-in / string-out contract. Shell gains three small view methods (`getState`, `getAvailableCommands`, `dispose`) — `handleInput` signature unchanged, so existing shell tests keep passing. No domain code moves.

**Tech stack:** `ink@7` (the actual install; Ink 7 does not expose `useCursor` / `usePaste`, so the `InputBox` draws a `█` overlay cursor and parses paste bursts inside the single `useInput` callback), `react@19` (Ink 7 peer), `@inkjs/ui` (Spinner, StatusMessage), `marked` + `marked-terminal` for markdown. `ink-testing-library` for component tests. `tsx` still runs TSX at dev time — no build step added.

**What was actually built vs. the plan.** A few paths in Phase 6–9 landed slightly differently:
- The command catalog lives in `src/app/command-catalog.ts` (shell-adjacent), not in a `src/tui/commands.ts` module — the shell is the authority for what commands are valid per phase, so the catalog sits next to it.
- There is no `src/tui/hooks/use-suggestions.ts`. `App` derives popup state inline from `shell.getAvailableCommands()` and the current input, and `SuggestionPopup` calls `filterCommands` itself. One less hook, one less indirection.
- Ink 7 landed in place of Ink 6, so `useCursor` / `usePaste` were replaced by a `█` cursor overlay in `InputBox` and paste handling inside the existing `useInput` callback.

**Design reference:** `docs/superpowers/specs/2026-04-20-ink-tui-design.md`.

**Working directory:** this worktree at `.worktrees/ink-tui` on branch `feature/ink-tui`. All commands run from the worktree root unless noted.

**Verification commands used throughout the plan:**
- `npm run check` — type check.
- `./node_modules/.bin/vitest run --exclude '.worktrees/**'` from the worktree root is not needed here because we *are* the worktree; run `npm test` instead. When verifying `main` from the parent checkout use the AGENTS.md command.

---

## Phase 1 — Scaffold & dependencies

### Task 1: Install Ink / React / markdown runtime deps

**Files:**
- Modify: `package.json`

**Step 1: Install runtime deps**

Run:
```bash
npm install ink react @inkjs/ui marked marked-terminal
```

Expected: `package.json` lists all five under `dependencies`, `package-lock.json` updated, `node_modules/ink` present.

**Step 2: Verify peer compatibility**

Run:
```bash
npm ls ink react @inkjs/ui marked marked-terminal
```

Expected: no `UNMET PEER DEPENDENCY` warnings. If Ink pulls a React version that differs from the top-level `react`, install the matching major (`npm install react@<major>`).

**Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add ink, react, @inkjs/ui, marked, marked-terminal"
```

---

### Task 2: Install dev-only deps and enable TSX

**Files:**
- Modify: `package.json`
- Modify: `tsconfig.json`

**Step 1: Install dev deps**

```bash
npm install --save-dev @types/react ink-testing-library
```

**Step 2: Enable JSX in TypeScript**

Edit `tsconfig.json`'s `compilerOptions`: add `"jsx": "react-jsx"` and `"jsxImportSource": "react"`. Do not change any other option.

**Step 3: Confirm the type checker still passes**

Run:
```bash
npm run check
```

Expected: exit 0, no errors.

**Step 4: Smoke-render a throwaway Ink component to prove the pipeline works**

Create `src/tui/__smoke__.tsx` with:

```tsx
import React from 'react';
import {render, Text} from 'ink';

render(<Text color="green">codex-dm tui smoke ok</Text>);
```

Run:
```bash
npx tsx src/tui/__smoke__.tsx
```

Expected: green text `codex-dm tui smoke ok` appears, process exits. Delete the file:

```bash
rm src/tui/__smoke__.tsx
```

**Step 5: Commit**

```bash
git add package.json package-lock.json tsconfig.json
git commit -m "chore: enable TSX via react-jsx, add ink-testing-library"
```

---

## Phase 2 — Shell contract additions (TDD)

### Task 3: Failing test for `shell.getState()` phase transitions

**Files:**
- Create: `tests/app/shell-view-state.test.ts`

**Step 1: Write the failing test**

Use the same in-memory data-dir pattern other `tests/app/*.test.ts` files use (see `tests/app/live-session.test.ts` for the `CODEX_DM_DATA_DIR` tmp-dir setup and stubs for `runNarration` / `generateDraft`). The test drives `shell.handleInput` through:

1. initial state → `phase === 'idle'`
2. `/campaign create` → `phase === 'campaign_create:system'`
3. `<system-id>@<version>` → `'campaign_create:name'`
4. a campaign name → `'campaign_create:play_mode'`
5. `mixed` → `'campaign_create:character'` *and* `activeCampaign.name` populated
6. `/character import <template-id>` (stubbed so no Codex call is needed) → `'session'` + `activeSession` populated
7. `/campaign end-session` → back to `'idle'` and `activeSession` cleared

Assert after each step: `shell.getState().phase` equals the expected literal, and the extras (`activeCampaign`, `activeSession`, `systemModule`, `playMode`) are the exact expected shape.

**Step 2: Run test, confirm it fails**

```bash
./node_modules/.bin/vitest run tests/app/shell-view-state.test.ts
```

Expected: FAIL — `shell.getState is not a function`.

**Step 3: Commit (test only, no implementation yet)**

```bash
git add tests/app/shell-view-state.test.ts
git commit -m "test: shell view state phase transitions (failing)"
```

---

### Task 4: Implement `shell.getState()`

**Files:**
- Modify: `src/app/shell.ts`

**Step 1: Implementation sketch**

- Add a type:
  ```ts
  export type Phase =
    | 'idle'
    | 'campaign_create:system'
    | 'campaign_create:name'
    | 'campaign_create:play_mode'
    | 'campaign_create:character'
    | 'session';

  export type ShellViewState = {
    phase: Phase;
    activeCampaign?: { id: string; name: string };
    activeSession?:  { id: string; title: string };
    systemModule?:   { id: string; version: string };
    playMode?:       PlayMode;
    onboardingStep?: string;
  };
  ```
- In `createCliShell`, add `function getState(): ShellViewState`. It reads `onboarding` and `state`, plus `campaigns.get(state.activeCampaignId)` and `sessions.listByCampaign(...)` when needed, to populate extras.
- Phase derivation rules:
  - `onboarding === null && state.attachedSession === null` → `'idle'`.
  - `onboarding` present → map `onboarding.step` ∈ `{system,name,play_mode,character}` to the matching `'campaign_create:<step>'`.
  - otherwise → `'session'`.
- Return `getState` from `createCliShell`.

**Step 2: Run the failing test**

```bash
./node_modules/.bin/vitest run tests/app/shell-view-state.test.ts
```

Expected: PASS.

**Step 3: Make sure nothing else regressed**

```bash
npm run check && npm test -- --exclude '.worktrees/**'
```

Wait — we *are* the worktree. Run:

```bash
npm run check && npm test
```

Expected: exit 0, all tests passing.

**Step 4: Commit**

```bash
git add src/app/shell.ts
git commit -m "feat(shell): expose getState() for TUI view"
```

---

### Task 5: Failing test for `shell.getAvailableCommands()`

**Files:**
- Modify: `tests/app/shell-view-state.test.ts`

**Step 1: Extend the test**

For each distinct phase observed while driving the scenario in Task 3, snapshot `shell.getAvailableCommands().map(c => c.name)` and assert against the exact whitelist:

- `idle`: `['systems', 'campaign list', 'campaign create', 'campaign resume', 'quit']`
- `campaign_create:system`: `['systems', 'quit']`
- `campaign_create:name`: `['quit']`
- `campaign_create:play_mode`: `['quit']`
- `campaign_create:character`: `['character create', 'character import', 'character choose', 'quit']`
- `session`: the full list (keep it in a `const SESSION_COMMANDS = [...]` so the assertion is readable). Exact content:
  `['systems', 'campaign status', 'campaign end-session', 'campaign draft', 'character list', 'character import', 'character create', 'character choose', 'character export', 'character reload', 'rules', 'checkpoint', 'policy show', 'policy diff', 'policy set', 'policy activate', 'audit', 'explain-turn', 'quit']`

Also assert each entry has `summary: string` and optional `argsHint` is a string when present.

**Step 2: Run, confirm failure**

```bash
./node_modules/.bin/vitest run tests/app/shell-view-state.test.ts
```

Expected: FAIL — `getAvailableCommands is not a function`.

**Step 3: Commit**

```bash
git add tests/app/shell-view-state.test.ts
git commit -m "test: shell available commands per phase (failing)"
```

---

### Task 6: Implement `shell.getAvailableCommands()`

**Files:**
- Create: `src/app/command-catalog.ts`
- Modify: `src/app/shell.ts`

**Step 1: Build the static catalog**

`src/app/command-catalog.ts` exports:

```ts
export type CommandSuggestion = {
  name: string;       // e.g. 'campaign resume'
  summary: string;    // one-liner
  argsHint?: string;  // e.g. '<campaign-id>'
};

export const COMMAND_CATALOG: Record<Phase, CommandSuggestion[]> = { /* ... */ };
```

Populate with the lists from Task 5. Summaries should match `README.md`. Example entry:
```ts
{ name: 'campaign resume', summary: 'reconnect to the latest open session or start a new one', argsHint: '<campaign-id>' }
```

**Step 2: Wire it up in the shell**

In `createCliShell`, add:
```ts
function getAvailableCommands(): CommandSuggestion[] {
  return COMMAND_CATALOG[getState().phase];
}
```

Return it from `createCliShell`.

**Step 3: Run the test**

```bash
./node_modules/.bin/vitest run tests/app/shell-view-state.test.ts
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/app/command-catalog.ts src/app/shell.ts
git commit -m "feat(shell): expose getAvailableCommands per phase"
```

---

### Task 7: Implement `shell.dispose()`

**Files:**
- Modify: `src/app/shell.ts`
- Modify: `tests/app/shell-view-state.test.ts`

**Step 1: Write the failing test**

Add one test: after calling `shell.dispose()`, calling `shell.handleInput('/systems')` throws (because the DB is closed). Use `expect(...).rejects.toThrow()` (or `.toThrow` if sync).

**Step 2: Run, confirm failure**

```bash
./node_modules/.bin/vitest run tests/app/shell-view-state.test.ts
```

Expected: FAIL — `shell.dispose is not a function`.

**Step 3: Implement**

In `createCliShell`:
```ts
function dispose() {
  db.close();
}
```

Add it to the returned object.

**Step 4: Run, confirm pass**

```bash
./node_modules/.bin/vitest run tests/app/shell-view-state.test.ts
```

Expected: PASS.

**Step 5: Full test sweep**

```bash
npm run check && npm test
```

Expected: exit 0.

**Step 6: Commit**

```bash
git add src/app/shell.ts tests/app/shell-view-state.test.ts
git commit -m "feat(shell): add dispose() to close sqlite handle"
```

---

## Phase 3 — Markdown pipeline (TDD)

### Task 8: Failing test for `renderMarkdown`

**Files:**
- Create: `tests/tui/markdown-render.test.ts`

**Step 1: Write the tests**

```ts
import {describe, expect, it} from 'vitest';
import {renderMarkdown} from '../../src/tui/markdown/render.js';

describe('renderMarkdown', () => {
  it('wraps bold in ANSI bold sequences', () => {
    const out = renderMarkdown('hello **world**');
    expect(out).toContain('\u001b[1m');
    expect(out).toContain('world');
  });

  it('renders fenced code blocks with a dim language label', () => {
    const out = renderMarkdown('```ts\nconst x = 1;\n```');
    expect(out).toContain('ts');
    expect(out).toContain('const x = 1;');
  });

  it('truncates messages above 8192 bytes', () => {
    const huge = 'x'.repeat(10_000);
    const out = renderMarkdown(huge);
    expect(out).toMatch(/… \(truncated\)/);
  });

  it('reflows text to the terminal width', () => {
    const previousColumns = process.stdout.columns;
    // @ts-expect-error override for test
    process.stdout.columns = 40;
    try {
      const out = renderMarkdown('a '.repeat(200).trim());
      const longestLine = Math.max(...out.split('\n').map((l) => l.replace(/\u001b\[[0-9;]*m/g, '').length));
      expect(longestLine).toBeLessThanOrEqual(40);
    } finally {
      // @ts-expect-error restore
      process.stdout.columns = previousColumns;
    }
  });
});
```

**Step 2: Run, confirm failure**

```bash
./node_modules/.bin/vitest run tests/tui/markdown-render.test.ts
```

Expected: FAIL — module not found.

**Step 3: Commit**

```bash
git add tests/tui/markdown-render.test.ts
git commit -m "test: markdown renderer spec (failing)"
```

---

### Task 9: Implement `renderMarkdown`

**Files:**
- Create: `src/tui/markdown/render.ts`
- Create: `src/tui/markdown/index.ts` (re-export `renderMarkdown` only — no logic per repo rule)

**Step 1: Implement**

```ts
import {marked} from 'marked';
import {markedTerminal} from 'marked-terminal';

const MAX_BYTES = 8 * 1024;
let configured = false;

function configure(width: number) {
  marked.setOptions({});
  marked.use(markedTerminal({
    reflowText: true,
    width,
    emoji: false,
    unescape: true
  }));
  configured = true;
}

export function renderMarkdown(input: string): string {
  const raw = Buffer.byteLength(input, 'utf8') > MAX_BYTES
    ? `${input.slice(0, MAX_BYTES)}\n\n… (truncated)`
    : input;
  const width = Math.max(20, (process.stdout.columns ?? 80) - 6);
  configure(width); // re-configure each call so width tracks resizes
  const output = marked.parse(raw, {async: false}) as string;
  return output.replace(/\n+$/, '');
}
```

`configured` can be deleted — it is only there as a placeholder if you want to memoize later; if you do not use it, remove the variable so lint does not complain.

**Step 2: Add the barrel**

`src/tui/markdown/index.ts`:
```ts
export {renderMarkdown} from './render.js';
```

**Step 3: Run the test**

```bash
./node_modules/.bin/vitest run tests/tui/markdown-render.test.ts
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/tui/markdown/render.ts src/tui/markdown/index.ts
git commit -m "feat(tui): markdown renderer backed by marked-terminal"
```

---

## Phase 4 — Messages reducer (TDD)

### Task 10: Failing test for `messagesReducer`

**Files:**
- Create: `tests/tui/use-messages.test.ts`

**Step 1: Write the tests**

```ts
import {describe, expect, it} from 'vitest';
import {messagesReducer, type Message} from '../../src/tui/hooks/use-messages.js';

const base: Message = {id: 'a', role: 'user', text: 'hi'};

describe('messagesReducer', () => {
  it('appends a message', () => {
    const next = messagesReducer([], {type: 'append', message: base});
    expect(next).toEqual([base]);
  });

  it('replaces the last message', () => {
    const replacement: Message = {id: 'a', role: 'gm', text: 'hello'};
    const next = messagesReducer([base], {type: 'replaceLast', message: replacement});
    expect(next).toEqual([replacement]);
  });

  it('replaceLast on empty history is a no-op', () => {
    const next = messagesReducer([], {type: 'replaceLast', message: base});
    expect(next).toEqual([]);
  });
});
```

**Step 2: Run, confirm failure**

```bash
./node_modules/.bin/vitest run tests/tui/use-messages.test.ts
```

Expected: FAIL — module missing.

**Step 3: Commit**

```bash
git add tests/tui/use-messages.test.ts
git commit -m "test: messages reducer spec (failing)"
```

---

### Task 11: Implement `messagesReducer`

**Files:**
- Create: `src/tui/hooks/use-messages.ts`

```ts
import {useReducer} from 'react';

export type MessageRole = 'user' | 'gm' | 'system';

export type Message = {
  id: string;
  role: MessageRole;
  text: string;
};

export type MessagesAction =
  | {type: 'append';      message: Message}
  | {type: 'replaceLast'; message: Message};

export function messagesReducer(
  state: Message[],
  action: MessagesAction
): Message[] {
  if (action.type === 'append') {
    return [...state, action.message];
  }
  if (action.type === 'replaceLast') {
    if (state.length === 0) {
      return state;
    }
    return [...state.slice(0, -1), action.message];
  }
  return state;
}

export function useMessages() {
  return useReducer(messagesReducer, [] as Message[]);
}
```

Run:
```bash
./node_modules/.bin/vitest run tests/tui/use-messages.test.ts
```

Expected: PASS.

Commit:
```bash
git add src/tui/hooks/use-messages.ts
git commit -m "feat(tui): messages reducer and useMessages hook"
```

---

## Phase 5 — Command catalog drift guard (TDD)

### Task 12: Failing test that catalog matches `README.md`

**Files:**
- Create: `tests/tui/command-catalog.test.ts`

**Step 1: Write**

Parse `README.md`, extract every `\`/<name>[ <args>]?\`` occurrence inside the "In the live REPL" section. Assert that every command in `COMMAND_CATALOG.session` is present in the README, and every `/`-prefixed command in that README section is present in *some* phase of the catalog (except `/quit`, which is in every phase). Do not assert absolute equality — the catalog has phase slices and the README lists the union.

**Step 2: Run, confirm failure**

```bash
./node_modules/.bin/vitest run tests/tui/command-catalog.test.ts
```

Expected: FAIL — test assertions fail if the catalog is missing any README entry; at minimum, fails because test file imports something that may not yet be shaped for cross-check.

**Step 3: Fix catalog to reality and make test pass**

Iterate on `src/app/command-catalog.ts` until both directions hold. Commit when green.

```bash
npm test
```

Expected: exit 0.

Commit:
```bash
git add tests/tui/command-catalog.test.ts src/app/command-catalog.ts
git commit -m "test: command catalog ↔ README drift guard"
```

---

## Phase 6 — Suggestion popup (TDD component)

### Task 13: Failing component test

**Files:**
- Create: `tests/tui/suggestion-popup.test.tsx`

**Step 1: Write**

Render `<SuggestionPopup commands={COMMAND_CATALOG.idle} filter="ca" selectedIndex={0}/>` via `ink-testing-library`. Assert `lastFrame()` contains `campaign list`, `campaign create`, `campaign resume`, and does *not* contain `systems`. Assert the first row has the selection marker (`▸` or similar).

Also assert that with `filter=""` the popup renders the full idle list.

**Step 2: Run, fail**

```bash
./node_modules/.bin/vitest run tests/tui/suggestion-popup.test.tsx
```

Expected: FAIL — module missing.

Commit:
```bash
git add tests/tui/suggestion-popup.test.tsx
git commit -m "test: suggestion popup spec (failing)"
```

---

### Task 14: Implement suggestion popup

**Files:**
- Create: `src/tui/components/suggestion-popup.tsx`

**Step 1: Implement**

```tsx
import React from 'react';
import {Box, Text} from 'ink';
import type {CommandSuggestion} from '../../app/command-catalog.js';

type Props = {
  commands: CommandSuggestion[];
  filter: string;
  selectedIndex: number;
};

export function filterCommands(commands: CommandSuggestion[], filter: string): CommandSuggestion[] {
  const needle = filter.trim().toLowerCase();
  const matches = needle === ''
    ? commands
    : commands.filter((c) => c.name.toLowerCase().startsWith(needle));
  return matches.slice(0, 8);
}

export function SuggestionPopup({commands, filter, selectedIndex}: Props) {
  const matches = filterCommands(commands, filter);
  if (matches.length === 0) {
    return null;
  }
  return (
    <Box borderStyle="round" borderDimColor paddingX={1} flexDirection="column">
      {matches.map((cmd, i) => {
        const marker = i === selectedIndex ? '▸' : ' ';
        const argsHint = cmd.argsHint ? ` ${cmd.argsHint}` : '';
        return (
          <Box key={cmd.name}>
            <Text color={i === selectedIndex ? 'cyan' : undefined}>
              {marker} /{cmd.name}
              <Text dimColor>{argsHint}</Text>
              <Text dimColor>  {cmd.summary}</Text>
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}
```

**Step 2: Run tests**

```bash
./node_modules/.bin/vitest run tests/tui/suggestion-popup.test.tsx
```

Expected: PASS.

Commit:
```bash
git add src/tui/components/suggestion-popup.tsx
git commit -m "feat(tui): suggestion popup component"
```

---

## Phase 7 — Input box (TDD component)

### Task 15: Failing test for multi-line input behavior

**Files:**
- Create: `tests/tui/input-box.test.tsx`

**Step 1: Write**

Render `<InputBox onSubmit={spy}/>`. Using `stdin.write`:
- Type `"hello"` → assert `lastFrame()` shows `hello`.
- Write `"\u001b\r"` (Alt+Enter produces ESC-CR in many terminals) → assert `lastFrame()` shows two lines.
- Write `"\r"` (Enter) → assert `spy` called with `"hello\n"`.

For Shift+Enter there is no portable escape to emit in the test; we only exercise the Alt+Enter path here (Shift+Enter support is wired in the implementation and verified by hand).

Also cover:
- Ctrl+U clears the input (emit `"\u0015"`, assert frame no longer contains `hello`).
- Pasting `"line one\nline two"` via `stdin.write` is inserted as two visible lines (Ink delivers paste as a single burst; component must treat embedded `\n` as line breaks).

**Step 2: Run, confirm failure**

```bash
./node_modules/.bin/vitest run tests/tui/input-box.test.tsx
```

Expected: FAIL — module missing.

Commit:
```bash
git add tests/tui/input-box.test.tsx
git commit -m "test: input box spec (failing)"
```

---

### Task 16: Implement `InputBox`

**Files:**
- Create: `src/tui/components/input-box.tsx`

**Step 1: Implement**

Build an uncontrolled multi-line editor:

- Local state `{lines: string[], row: number, col: number}`.
- `useInput((input, key) => { ... })` handles single-char typing, arrow keys, Backspace, Delete, Home, End, Ctrl+U, Ctrl+C (delegate to `useApp().exit` with a confirm-once flag), and Enter vs Shift/Alt+Enter.
  - Enter: `key.return && !key.shift && !key.alt` → call `onSubmit(lines.join('\n'))` and reset.
  - Newline: `(key.return && (key.shift || key.alt))` → split current line at `col` and insert a new empty line.
- `usePaste((text) => { ... })` inserts the entire pasted text at the cursor, expanding embedded `\n`s into new rows.
- `useCursor` positions the terminal cursor at the current (row, col) so external cursor rendering is not needed.
- Render one `<Text>` per row inside a bordered `<Box>` with `paddingX={1}`.
- Clamp visible height to min 1, max 8 rows; above 8 rows, render only a window of 8 around the active row.

**Step 2: Run tests**

```bash
./node_modules/.bin/vitest run tests/tui/input-box.test.tsx
```

Expected: PASS.

Commit:
```bash
git add src/tui/components/input-box.tsx
git commit -m "feat(tui): multi-line input box with paste and cursor support"
```

---

## Phase 8 — Header, scrollback, footer, message (TDD)

### Task 17: Header component + test

**Files:**
- Create: `src/tui/components/header.tsx`
- Create: `tests/tui/header.test.tsx`

**Step 1: Failing test**

Render `<Header state={fakeState}/>` with a session-phase fake state that has `activeCampaign`, `activeSession`, `systemModule`, `playMode`. Assert `lastFrame()` contains the campaign name, session title, `systemId@version`, and `play=<mode>`. Then render with `phase='idle'` and assert the frame contains `idle` and none of the extras.

**Step 2: Implement the header**

Single `<Box>` with two rows. Top row: app name in bold + active campaign/session/system when present. Bottom row: `play=<mode>` and `phase=<phase>` dimmed.

**Step 3: Run**

```bash
./node_modules/.bin/vitest run tests/tui/header.test.tsx
```

Expected: PASS.

Commit:
```bash
git add src/tui/components/header.tsx tests/tui/header.test.tsx
git commit -m "feat(tui): header component with active session summary"
```

---

### Task 18: Message component + test

**Files:**
- Create: `src/tui/components/message.tsx`
- Create: `tests/tui/message.test.tsx`

**Step 1: Failing test**

Three cases:
- `role: 'user'` → `lastFrame()` contains `you ▸ ` and the raw text.
- `role: 'gm'` → frame contains ANSI for bold when input is `**bold**` (verify by `expect(frame).toContain('\u001b[1m')`).
- `role: 'system'` → frame contains `sys ▸ ` and the plain text, no markdown transformation.

**Step 2: Implement**

```tsx
import React from 'react';
import {Box, Text} from 'ink';
import {renderMarkdown} from '../markdown/render.js';
import type {Message} from '../hooks/use-messages.js';

const LABELS = {user: 'you', gm: 'GM ', system: 'sys'} as const;
const COLORS = {user: 'cyan', gm: 'green', system: 'gray'} as const;

export function MessageView({message}: {message: Message}) {
  const label = LABELS[message.role];
  const color = COLORS[message.role];
  const body = message.role === 'gm' ? renderMarkdown(message.text) : message.text;
  return (
    <Box flexDirection="row">
      <Text color={color}>{label} ▸ </Text>
      <Box flexDirection="column" flexGrow={1}>
        {body.split('\n').map((line, i) => (
          <Text key={i} dimColor={message.role === 'system'}>{line}</Text>
        ))}
      </Box>
    </Box>
  );
}
```

Run, commit.

```bash
./node_modules/.bin/vitest run tests/tui/message.test.tsx
git add src/tui/components/message.tsx tests/tui/message.test.tsx
git commit -m "feat(tui): message component with role-based rendering"
```

---

### Task 19: Scrollback component

**Files:**
- Create: `src/tui/components/scrollback.tsx`
- Create: `tests/tui/scrollback.test.tsx`

**Step 1: Failing test**

Render `<Scrollback messages={[user, gm]} pending={null}/>` and assert frame contains both messages. Then render with `pending='thinking'` and assert the frame contains a spinner-ish marker (`'⠋'` or the string `thinking`).

**Step 2: Implement**

Use Ink `<Static>` to render the finalized `messages` array. Below it, conditionally render the `@inkjs/ui` `<Spinner label={pending}/>` when `pending` is non-null.

Run, commit.

```bash
./node_modules/.bin/vitest run tests/tui/scrollback.test.tsx
git add src/tui/components/scrollback.tsx tests/tui/scrollback.test.tsx
git commit -m "feat(tui): scrollback component with pending spinner slot"
```

---

### Task 20: Footer component

**Files:**
- Create: `src/tui/components/footer.tsx`
- Create: `tests/tui/footer.test.tsx`

**Step 1: Failing test**

Render `<Footer pending={false}/>` and assert the hint line (`enter submit · shift+enter newline · ctrl+c exit`). Render `<Footer pending={true}/>` and assert a spinner or `thinking` is rendered.

**Step 2: Implement**

Thin wrapper: when `pending`, `@inkjs/ui` Spinner with label `GM is thinking…`; otherwise a dim `<Text>` with the hint line.

Run, commit.

```bash
git add src/tui/components/footer.tsx tests/tui/footer.test.tsx
git commit -m "feat(tui): footer with idle hints and thinking spinner"
```

---

## Phase 9 — App wiring (TDD)

### Task 21: `useSubmit` hook + test

**Files:**
- Create: `src/tui/hooks/use-submit.ts`
- Create: `tests/tui/use-submit.test.tsx`

**Step 1: Failing test**

Build a stub shell: `{getState: () => ({phase: 'session'}), handleInput: vi.fn(async () => ({output: 'ok'})), ...}`. Render a tiny harness component that calls `useSubmit(shell, dispatch)` and invokes it with `'hi'`. Assert `dispatch` received `append({role: 'user'})` then `append({role: 'gm', text: 'ok'})`. Repeat with `phase === 'idle'` and assert the reply is `role: 'system'`. Repeat with a rejecting handler and assert the reply is `role: 'system'` + starts with `'Error: '`.

**Step 2: Implement**

```ts
import {useCallback, useState} from 'react';
import type {Message} from './use-messages.js';

type ShellLike = {
  handleInput(line: string): Promise<{output: string}>;
  getState(): {phase: string};
};

export function useSubmit(
  shell: ShellLike,
  dispatch: (action: {type: 'append'; message: Message}) => void
) {
  const [pending, setPending] = useState(false);

  const submit = useCallback(async (text: string) => {
    if (pending) return;
    const user: Message = {id: crypto.randomUUID(), role: 'user', text};
    dispatch({type: 'append', message: user});
    setPending(true);
    try {
      const {output} = await shell.handleInput(text);
      const role = shell.getState().phase === 'session' ? 'gm' : 'system';
      dispatch({type: 'append', message: {id: crypto.randomUUID(), role, text: output}});
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      dispatch({type: 'append', message: {id: crypto.randomUUID(), role: 'system', text: `Error: ${message}`}});
    } finally {
      setPending(false);
    }
  }, [shell, dispatch, pending]);

  return {submit, pending};
}
```

Run, commit.

```bash
git add src/tui/hooks/use-submit.ts tests/tui/use-submit.test.tsx
git commit -m "feat(tui): useSubmit hook with pending state and error handling"
```

---

### Task 22: Root `<App>` component + test

**Files:**
- Create: `src/tui/app.tsx`
- Create: `tests/tui/app.test.tsx`

**Step 1: Failing test**

Build a stub shell exposing `getWelcomeMessage`, `getState`, `getAvailableCommands`, `handleInput`, `dispose`. Render `<App shell={stub}/>`. Cases:

- Initial frame contains the welcome message as a system bubble.
- `stdin.write('/ca')` — frame contains the three `/campaign …` entries from the idle catalog.
- `stdin.write('\t')` (Tab) — input box shows `/campaign ` (first match completed).
- `stdin.write('\u001b')` (Esc) — popup disappears, input preserved.
- Type `'hi\r'` (Enter) — frame contains `you ▸ hi` and the stubbed reply. `stub.handleInput` called with `'hi'`.
- `stdin.write('/quit\r')` — `waitUntilExit()` resolves.

**Step 2: Implement**

```tsx
import React, {useEffect, useState} from 'react';
import {Box, useApp, useInput} from 'ink';
import {Header} from './components/header.js';
import {Scrollback} from './components/scrollback.js';
import {SuggestionPopup, filterCommands} from './components/suggestion-popup.js';
import {InputBox} from './components/input-box.js';
import {Footer} from './components/footer.js';
import {useMessages} from './hooks/use-messages.js';
import {useSubmit} from './hooks/use-submit.js';
import type {CliShell} from '../app/shell.js';

type Props = {shell: CliShell};

export function App({shell}: Props) {
  const {exit} = useApp();
  const [messages, dispatch] = useMessages();
  const {submit, pending} = useSubmit(shell, dispatch);
  const [input, setInput] = useState('');
  const [popupIndex, setPopupIndex] = useState(0);

  useEffect(() => {
    dispatch({type: 'append', message: {id: crypto.randomUUID(), role: 'system', text: shell.getWelcomeMessage()}});
  }, [dispatch, shell]);

  const state = shell.getState();
  const allCommands = shell.getAvailableCommands();
  const showPopup = input.trimStart().startsWith('/') && !input.includes('\n');
  const filter = showPopup ? input.trimStart().slice(1) : '';
  const popupMatches = showPopup ? filterCommands(allCommands, filter) : [];

  useInput((_, key) => {
    if (!showPopup || popupMatches.length === 0) return;
    if (key.upArrow)   setPopupIndex((i) => (i - 1 + popupMatches.length) % popupMatches.length);
    if (key.downArrow) setPopupIndex((i) => (i + 1) % popupMatches.length);
    if (key.tab || (key.return && !key.shift && !key.alt)) {
      setInput(`/${popupMatches[popupIndex]!.name} `);
      setPopupIndex(0);
    }
    if (key.escape) setPopupIndex(0);
  }, {isActive: showPopup});

  const handleSubmit = async (text: string) => {
    const line = text.trim();
    if (line === '') return;
    if (line === '/quit') { exit(); return; }
    setInput('');
    await submit(line);
  };

  return (
    <Box flexDirection="column" height={process.stdout.rows}>
      <Header state={state}/>
      <Box flexGrow={1} flexDirection="column">
        <Scrollback messages={messages} pending={pending ? 'GM is thinking…' : null}/>
      </Box>
      {showPopup && popupMatches.length > 0 && (
        <SuggestionPopup commands={allCommands} filter={filter} selectedIndex={popupIndex}/>
      )}
      <InputBox value={input} onChange={setInput} onSubmit={handleSubmit} disabled={pending}/>
      <Footer pending={pending}/>
    </Box>
  );
}
```

Make `InputBox` controlled (accept `value` and `onChange`) — adjust Task 16 if it was uncontrolled. If it was uncontrolled, add an imperative `onChange` path now and update its test.

**Step 3: Run**

```bash
./node_modules/.bin/vitest run tests/tui/app.test.tsx
```

Expected: PASS.

Commit:
```bash
git add src/tui/app.tsx tests/tui/app.test.tsx src/tui/components/input-box.tsx
git commit -m "feat(tui): app root with popup, submit, and quit plumbing"
```

---

### Task 23: Wire CLI entry and delete the readline REPL

**Files:**
- Modify: `src/cli.ts`
- Delete: `src/terminal/repl.ts`
- Modify: any test that imports `../terminal/repl.js` (none expected — check with `grep`)

**Step 1: Confirm no dependents**

```bash
./node_modules/.bin/grep -rln "terminal/repl" src tests || true
```

Expected: no output. If any matches exist, stop and reassess — they need to migrate first.

**Step 2: Rewrite `src/cli.ts`**

```ts
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import React from 'react';
import {render} from 'ink';
import {createCliShell} from './app/shell.js';
import {App} from './tui/app.js';

export async function main(env = process.env) {
  process.loadEnvFile?.();

  if (!process.stdin.isTTY) {
    console.error('codex-dm TUI requires a TTY. Drive the shell programmatically via createCliShell.');
    process.exitCode = 1;
    return;
  }

  const shell = createCliShell(env);
  const instance = render(<App shell={shell}/>);
  await instance.waitUntilExit();
  shell.dispose();
}

const entrypoint = process.argv[1];

if (entrypoint && import.meta.url === pathToFileURL(path.resolve(entrypoint)).href) {
  void main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exitCode = 1;
  });
}
```

Rename `src/cli.ts` to `src/cli.tsx` so TSX parses correctly. Update the `dev` script in `package.json` if it referenced the extension (`tsx src/cli.ts` → `tsx src/cli.tsx`).

**Step 3: Delete the readline REPL**

```bash
git rm src/terminal/repl.ts
```

Check whether `src/terminal/` is now empty apart from `commands.ts` (parser used elsewhere). If only `commands.ts` remains, leave the directory. If `commands.ts` is no longer used in the TUI (it is not), move it to `src/tui/commands/parse.ts` in a follow-up — not in this plan.

**Step 4: Type-check and test**

```bash
npm run check && npm test
```

Expected: exit 0.

**Step 5: Commit**

```bash
git add -u
git add src/cli.tsx
git commit -m "feat(cli): mount Ink TUI; remove readline REPL"
```

---

## Phase 10 — Verification

### Task 24: Full test sweep + lint check (if present)

**Step 1:** `npm run check` → exit 0.
**Step 2:** `npm test` → all 375+ existing tests pass, plus new TUI tests.
**Step 3:** If a lint script exists (`npm run lint`?), run it and fix any violations without disabling rules (per global CLAUDE.md).

**Step 4: Commit any small fixes**

```bash
git add -u
git commit -m "chore: address lint findings from TUI landing"
```
(skip if there is nothing to commit)

---

### Task 25: Hand verification checklist

This is a manual pass before requesting review. Do *not* skip — type checks and unit tests do not verify feature correctness (per global repo guidance).

Run:
```bash
CODEX_DM_DATA_DIR=$(mktemp -d) npm run dev
```

Verify in order:

1. **Welcome.** A system bubble shows the welcome message. Header shows `phase=idle`.
2. **Slash popup.** Type `/`. Popup opens with idle commands. Type `ca` — three entries remain. Press `Esc` — popup disappears, input preserved.
3. **Campaign create.** Type `/campaign create` → Enter. Prompt appears. Type `example-fantasy@0.2.0` → Enter. Type `Smoke Test` → Enter. Type `solo` → Enter. Header updates to show campaign + play mode.
4. **Character onboarding.** Type `/character import <a template id from systems/example-fantasy/0.2.0/templates/characters/>` → Enter. Session starts; GM opening renders as markdown (bold, headings if present).
5. **Markdown.** In-session, type `/rules cover` (or any query). Reply renders cleanly with markdown formatting.
6. **Multi-line.** Type one line, press Alt+Enter (Option+Enter on macOS), type a second line, Enter. Input submits as two-line prose.
7. **Error path.** Type `/checkpoint` with no label. System error bubble appears, red prefix, shell stays responsive.
8. **Resize.** While idle, resize the terminal. Layout reflows; no corruption.
9. **Resize mid-reply.** Send a prompt; while spinner is visible, resize. No crash.
10. **Exit.** `/quit` → process exits 0. Re-run — state restored via SQLite.

If any step fails, file a follow-up in the plan (append as a new task) and fix before requesting review.

---

### Task 26: Update `README.md`

**Files:**
- Modify: `README.md`

**Step 1:** Under the "In the live REPL" section add a one-liner:

> The TUI renders markdown, shows contextual `/` suggestions as you type, and supports multi-line input (Shift/Alt+Enter for newline, Enter to submit). `Ctrl+C` exits (twice while GM is thinking).

**Step 2:** Commit.

```bash
git add README.md
git commit -m "docs: describe new TUI interaction model"
```

---

### Task 27: Final verification + branch handoff

**Step 1:** `npm run check && npm test` one last time.

**Step 2:** Review the diff range before requesting review:

```bash
git log --oneline main..HEAD
git diff main...HEAD --stat
```

**Step 3:** Use `superpowers:finishing-a-development-branch` to decide between merge / PR / cleanup.

---

## Notes and gotchas

- **Ink 7 (actual install).** `npm install ink@latest` resolved Ink 7, which does **not** expose `useCursor` or `usePaste`. `InputBox` manually tracks cursor position and renders a `█` placeholder char, and handles paste inside the single `useInput` callback (it fires once with the whole burst per the Ink docs).
- **React 19 peer.** Ink 7 peers on React 19. `@types/react` version should match. If install complains, use `@types/react@19` (or whatever Ink's peer range permits).
- **Test isolation.** Every new test file that touches `createCliShell` must set `CODEX_DM_DATA_DIR` to a freshly-created `mkdtempSync` directory — see `tests/app/live-session.test.ts` for the existing pattern. Do not reuse the repo's default data dir from tests.
- **No `any`.** Per global repo rules, do not reach for `any`. Prefer `unknown` with narrow guards when a type must be loose (for example parsing the shell's throwable errors).
- **Commit hygiene.** Every task's commit step is mandatory. Do not batch multiple tasks into one commit. Each commit should leave tests green.

---

## Skills to invoke during execution

- `superpowers:test-driven-development` for every Phase 2–9 task.
- `superpowers:verification-before-completion` before the Task 27 handoff.
- `superpowers:finishing-a-development-branch` at the very end.
