# SW-53: Terminal-Independent Use Cases and `apps/tui` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the text-in, text-out `CliShell` seam with a typed `use-cases/` facade and handles. Move parsing, routing, the command catalog, the campaign dialog and every player-facing string into `src/apps/tui/`.

**Architecture:**
- A scripted move renames `src/app/` → `src/use-cases/` and `src/tui/` → `src/apps/tui/`, with boundary rules for `apps/`.
- A types-only contract fixes the facade and handle interfaces. After it, two lanes run at once:
  - **Lane U (serial):** merged character operations, the typed session handle, the facade.
  - **Lane T (parallel worktree):** presenters, then the TUI controller, written against the contract and tested with fakes.
- A switch task wires the TUI to the facade and deletes the shell, the text command handlers and the duplicates.
- Docs and the PR come last.
- Until the switch, the old shell keeps working. The live session's text command handlers become thin adapters over the new typed methods, so every commit stays green.

**Tech Stack:** TypeScript (NodeNext), Node 26, React + ink, ink-testing-library, Vitest 3, ESLint 10 flat config with typescript-eslint `strictTypeChecked`, Prettier. The Task 1 codemod runs from the session scratchpad (ts-morph worked for SW-52).

**Spec:** `docs/superpowers/specs/2026-11-27-sw-53-use-cases-and-apps-design.md`. Its decisions, its command mapping table, its "Intended changes" list and its "Calls made by the design author" list are authoritative. This plan does not repeat them.

## Global Constraints

- Player-visible text does not change, except for the spec's "Intended changes" and "Calls made by the design author". Copy every string verbatim from the code it replaces.
- `use-cases/` formats no player text and knows no slash syntax. That holds from Task 7 on; before it, only the transitional adapters named in Task 4 may format.
- Expected failures cross the seam as `{ ok: false, error: { kind, … } }` data. No error classes cross it. Unexpected failures stay exceptions.
- Apps (`src/apps/<app>/`) import only `#use-cases/index.js` and `#shared/*`. They never import a domain or another app.
- `src/use-cases/live-session/gm-runtime.ts` and `src/use-cases/studio.ts` keep their content except import paths. `src/gm/` changes only where an import path must follow a move. SW-54 starts after this PR merges.
- The `event_log` schema does not change. Character operations before the first session write no events.
- `index.ts` files only re-export. No `any`, no `eslint-disable`, no weakened lint options. ESLint caps in `src/`: 150 lines per function, 400 per file.
- No new runtime dependencies.
- Commits carry no attribution trailer of any kind. Branch `feature/sw-53-make-app-independent-of-the-terminal-and-move`. One squash-merged PR. Never push to `main`.
- Before relying on an ink, React, Vitest or ESLint API, check its current docs with context7.
- CI set (run in bash, not zsh): `bash -c 'for c in "npm run format:check" "npm run lint" "npm run check" "npm test" "npm run module:check"; do $c || exit 1; done'`. While `.worktrees/` exist, use `./node_modules/.bin/vitest run --no-file-parallelism --exclude ".worktrees/**"` instead of `npm test`.

## Review Focus

1. **A use case throws mid-input**, for example an unknown template id or a missing policy version. Expected: exactly one `Error: <message>` system reply, the TUI state unchanged, and the input box enabled again. Pinned in Task 6.
2. **The session opening fails right after onboarding produces the first playable character.** Expected: the character result, then `Error: <message>`, the TUI in `idle`, and a following `/campaign resume <id>` opens a session. Pinned in Task 6 (fake) and Task 7 (real facade).
3. **Multi-word arguments**, such as `/character choose Moss-road caravan child`, `/campaign draft misty vale` and `/policy set a.b some value`. Expected: they reach the use case joined with single spaces, as today. Pinned in Task 6.
4. **Character operations before the first session.** Expected: no events and no crash, and the character is playable in the session that follows. Pinned in Task 3 and Task 5.
5. **Non-GM replies during a session** (`/rules`, `/policy show`, `/audit`, `/campaign foo`). Expected: system role. Free text and unknown slash commands still reach the GM. Pinned in Task 6.

---

### Task 1: Scripted move and `apps/` boundary rules

**Files:**
- Move (`git mv`): `src/app/` → `src/use-cases/`, `src/tui/` → `src/apps/tui/`, `tests/app/` → `tests/use-cases/`, `tests/tui/` → `tests/apps/tui/`
- Modify: `package.json` `imports`: drop `#app/*` and `#tui/*`; add `"#use-cases/*": "./src/use-cases/*"` and `"#apps/*": "./src/apps/*"`
- Create: `src/use-cases/index.ts`
- Modify: `eslint/boundaries.mjs`, `tests/architecture/layout.test.ts`, `tests/architecture/boundaries.test.ts`
- Modify: every importer of the moved files (codemod), including `src/entrypoints/cli.tsx`

**Interfaces:**
- Produces:
  - `#use-cases/*` and `#apps/*` aliases.
  - `export const APPS = ['tui']` in `eslint/boundaries.mjs`.
  - `LAYER_RULES['use-cases']`, which takes the old `app` entry, and `LAYER_RULES.apps = ['use-cases', 'shared']`. The `app` and `tui` entries are removed.
  - `src/use-cases/index.ts`, re-exporting what `src/apps/tui/` and `src/entrypoints/cli.tsx` use today: `createCliShell`, `type CliShell`, `type ShellViewState`, `type Phase`, `COMMAND_CATALOG`, `type CommandSuggestion`.

- [ ] **Step 1: Record the baseline.** Run `npm test` and note the number of test files and tests.
- [ ] **Step 2: Write and run the codemod in the scratchpad.** It does the four `git mv` moves and rewrites `#app/` → `#use-cases/` and `#tui/` → `#apps/tui/` everywhere. Code under `src/apps/tui/` that imports from `use-cases/` switches to `#use-cases/index.js`. It also checks `new URL(…, import.meta.url)` targets in the moved files and fixes any whose depth changed. `src/apps/tui/` is one level deeper than `src/tui/`.
- [ ] **Step 3: Add the `apps` boundary blocks** in `buildBoundaryConfigs`, mirroring `domainPatterns`. There is one block per entry of `APPS`, matching `src/apps/<app>/**/*.{ts,tsx}`, and `apps` is excluded from the per-layer blocks the way `domains` is. Patterns:
  - `^#apps/` with the message "Inside src/apps/<app>/ use relative imports; apps never import each other."
  - `^(\.\./)+(<LAYERS>|<other APPS>)/` with the message "must use a # alias".
  - `^#(<layers other than use-cases and shared>)/` with the message "may import only from: use-cases, shared".
  - `^#use-cases/(?!index\.js$)` with the message "Import use-cases only through #use-cases/index.js."
- [ ] **Step 4: Update the architecture tests.**
  - `layout.test.ts` gains `it('lists every app under src/apps/ in APPS')`, asserting `entries(src/apps/, 'directories')` equals `[...APPS].sort()`.
  - `boundaries.test.ts` pins the four app patterns above, the same way it pins the domain patterns.
- [ ] **Step 5: Run the CI set.** Expected: all green, with the same test file and test counts as Step 1.
- [ ] **Step 6: Commit** `refactor: rename app/ to use-cases/ and move tui/ under apps/ (SW-53)`.

### Task 2: Use-cases contract (types only)

**Files:**
- Create: `src/use-cases/api/results.ts`, `src/use-cases/api/views.ts`, `src/use-cases/api/handles.ts`, `src/use-cases/api/play-modes.ts`
- Modify: `src/use-cases/index.ts`. Also modify the `#domains/*/index.ts` barrels if a type below is not exported yet: `PolicyDiffEntry`, `CharacterSummary`, `AuditEventEntry`, `OwnerAuditEntry`, `TurnExplanationDossier`, `GmEnginePolicy`, `GmPolicySummary`.
- Test: `tests/use-cases/api/play-modes.test.ts`

**Interfaces:**
- Produces: every type below, exported from `#use-cases/index.js`. These names are binding for Tasks 3–7.

```ts
// results.ts
export type UseCaseResult<T, E extends { kind: string }> =
  | { ok: true; value: T }
  | { ok: false; error: E };
export type SystemNotInstalled = { kind: 'system_not_installed'; systemId: string; systemVersion: string };
export type EmptyCampaignName = { kind: 'empty_campaign_name' };
export type CampaignNotFound = { kind: 'campaign_not_found'; campaignId: string };
export type NoPlayableCharacter = { kind: 'no_playable_character'; campaignId: string };
export type NoActiveDraft = { kind: 'no_active_draft' };
export type NoCharacters = { kind: 'no_characters' };

// views.ts (domain types are re-exported, not redefined)
export type SystemSummary = { id: string; version: string; displayName: string; defaultLocale: string; supportedLocales: string[] };
export type CampaignInfo = { id: string; name: string; systemModuleId: string; systemModuleVersion: string; playMode: PlayMode };
export type CampaignSummary = CampaignInfo & { latestSession: { title: string; status: string } | null };
export type SessionInfo = { id: string; title: string };
export type Narration = { text: string };
export type CharacterDraftView = { draftId: string; currentStepId: string | null; nextPrompt: string | null };
export type DraftChoiceOutcome =
  | { status: 'continued'; draft: CharacterDraftView }
  | { status: 'completed'; characterId: string };
export type RuleHit = { title: string };
export type CheckpointInfo = { id: string; label: string };
export type ActivePolicyView = { version: number; enginePolicy: GmEnginePolicy; policySummary: GmPolicySummary };
export type AuditEntry = OwnerAuditEntry | AuditEventEntry;
export type CampaignDraftResult = { title: string; slug: string; files: string[]; canonPromoted: boolean; canonEntryId?: string }; // match studio's generateCampaign result exactly
export type SessionEndResult = { kind: 'wrapped_up'; wrapUp: Narration } | { kind: 'wrap_up_failed'; message: string };

// handles.ts
export type CampaignCharacters = {
  list(): CharacterSummary[];
  hasPlayableCharacter(): boolean;
  activeDraft(): CharacterDraftView | null;
  importTemplate(templateId: string): { characterId: string };
  startDraft(seedPrompt: string): Promise<CharacterDraftView>;
  choose(selection: string): Promise<UseCaseResult<DraftChoiceOutcome, NoActiveDraft>>;
  exportFirst(): UseCaseResult<{ characterId: string; filePath: string }, NoCharacters>;
  reloadFirst(): UseCaseResult<{ characterId: string; displayName: string }, NoCharacters>;
};
export type SessionPolicy = {
  show(): ActivePolicyView;
  diff(fromVersion: number, toVersion: number): PolicyDiffEntry[];
  set(path: string, rawValue: string): { version: number };
  activate(version: number): { version: number };
};
export type SessionHandle = {
  readonly campaign: CampaignInfo;
  readonly session: SessionInfo;
  readonly characters: CampaignCharacters;
  readonly policy: SessionPolicy;
  runGmTurn(text: string): Promise<Narration>;
  searchRules(query: string): RuleHit | null;
  saveCheckpoint(label: string): Promise<CheckpointInfo>;
  getAudit(): AuditEntry[];
  explainTurn(selector: string): TurnExplanationDossier | null; // 'latest' or a turn id
  draftCampaign(theme: string): Promise<CampaignDraftResult>;
  end(): Promise<SessionEndResult>; // closes the session in both outcomes
};
export type SessionOpened = { session: SessionHandle; opening: Narration };
export type CampaignOnboarding = {
  readonly campaign: CampaignInfo;
  readonly characters: CampaignCharacters;
  startSession(): Promise<UseCaseResult<SessionOpened, NoPlayableCharacter>>;
};
export type ResumeOutcome =
  | { kind: 'onboarding'; onboarding: CampaignOnboarding }
  | { kind: 'session'; session: SessionHandle; opening: Narration };
export type CreateCampaignInput = { systemId: string; systemVersion: string; name: string; playMode: PlayMode };
export type Storywarden = {
  listSystems(): SystemSummary[];
  listCampaigns(): CampaignSummary[];
  createCampaign(input: CreateCampaignInput): UseCaseResult<CampaignOnboarding, SystemNotInstalled | EmptyCampaignName>;
  resumeCampaign(campaignId: string): Promise<UseCaseResult<ResumeOutcome, CampaignNotFound>>;
  dispose(): void;
};

// play-modes.ts
export const PLAY_MODES: readonly PlayMode[];             // playModeSchema.options
export function parsePlayMode(value: string): PlayMode | null; // trims, null when invalid
```

- [ ] **Step 1: Write the failing test.** `play-modes.test.ts`:
  - `PLAY_MODES` equals `['solo', 'kids', 'mixed']`.
  - `parsePlayMode(' kids ')` returns `'kids'`.
  - `parsePlayMode('party')` returns `null`.
- [ ] **Step 2: Run it.** Command: `./node_modules/.bin/vitest run tests/use-cases/api/play-modes.test.ts`. Expected: FAIL, because the module does not exist yet.
- [ ] **Step 3: Write the four files and the re-exports.** Read the studio's `generateCampaign` return type, and make `CampaignDraftResult` match it field for field.
- [ ] **Step 4: Run the test, then `npm run check` and `npm run lint`.** Expected: PASS and clean.
- [ ] **Step 5: Commit** `feat: typed use-cases contract (SW-53)`.

> After Task 2, start Lane T (Tasks 6a and 6b) in a worktree under `.worktrees/sw53-tui`, branched from this commit, with `node_modules` symlinked. Lane U (Tasks 3–5) continues on the feature branch. Lane T touches only new files under `src/apps/tui/{presenters,commands,controller}/` and `tests/apps/tui/{presenters,commands,controller}/`.

### Task 3: Merged character operations (Lane U)

**Files:**
- Create: `src/use-cases/characters/campaign-characters.ts`, plus helpers in `src/use-cases/characters/` as the line caps require
- Move: `commitCharacterReconciliation` and `persistCompletedCharacterDraft` from `src/use-cases/live-session/command-handlers/character-persistence.ts` into `src/use-cases/characters/`
- Test: `tests/use-cases/characters/campaign-characters.test.ts`

**Interfaces:**
- Consumes: `CampaignCharacters`, `CharacterDraftView`, `DraftChoiceOutcome`, `NoActiveDraft`, `NoCharacters` (Task 2).
- Produces:
```ts
export type CharacterSessionContext = { sessionId: string; eventLog: Storage['eventLog']; toolContext: ToolContext };
export type CampaignCharactersDeps = {
  campaignId: string;
  transaction: Storage['transaction'];
  runtime: Pick<CampaignRuntime, 'characterService' | 'creationService' | 'characterScope'>;
  session: CharacterSessionContext | null;
};
export function createCampaignCharacters(deps: CampaignCharactersDeps): CampaignCharacters;
```
  - Behaviour follows `src/use-cases/live-session/command-handlers/character*.ts`: the same events, inside the same transactions, when `session` is set. With `session: null` it writes no events.
  - The active draft lives in the closure.
  - `choose` falls back to `applyValue` on `CreationStepHasNoOptionsError`, and persists the character when no step is left.
  - `exportFirst` and `reloadFirst` act on `characterScope.list()[0]`.
  - `hasPlayableCharacter()` is `characterScope.listPlayableSummaries().length > 0`.

- [ ] **Step 1: Write the failing tests.** Build the campaign runtime over a temp data dir, the way `tests/use-cases/live-session/support.ts` and the character-commands tests do.
  - `it('imports a template and records character_imported and character_state_reconciled with a session')`
  - `it('writes no events without a session and the character is playable afterwards')` (Review Focus 4)
  - `it('continues a draft step by step and returns completed with the character id')`
  - `it('applies a free value when the step has no options')`
  - `it('returns no_active_draft when choose runs without a draft')`
  - `it('returns no_characters from exportFirst and reloadFirst on an empty campaign')`
  - `it('records character_creation_started when a draft starts in a session')`
- [ ] **Step 2: Run them.** Expected: FAIL, because the module does not exist.
- [ ] **Step 3: Implement `createCampaignCharacters`.**
- [ ] **Step 4: Point the live session's `/character` text handler at it.** Build one instance in `createLiveCommandHandlers` with the session context and turn the handler into args → call → today's text. Delete the moved helpers' old file. `LiveSessionState.activeCharacterDraft` goes away.
- [ ] **Step 5: Run the new tests and `tests/use-cases/live-session/character-commands.test.ts`.** Expected: PASS. The session wording of the messages does not change.
- [ ] **Step 6: Commit** `refactor: one implementation of the campaign character operations (SW-53)`.

### Task 4: Typed session handle (Lane U)

**Files:**
- Modify: `src/use-cases/bootstrap.ts`, `src/use-cases/live-session/{narration.ts,session-lifecycle.ts,gm-turn.ts,types.ts}`. Put the new methods in new files under `src/use-cases/live-session/`, for example `session-handle.ts` and `session-policy.ts`.
- Modify: `src/use-cases/live-session/command-handlers/*`. Each becomes a transitional adapter: args → typed method → today's text. They are deleted in Task 7.
- Modify: `src/use-cases/shell/session-attachment.ts`, `src/use-cases/shell/campaign-commands.ts` (`endSession`), to follow the renamed lifecycle methods
- Test: `tests/use-cases/live-session/*.test.ts`, `tests/e2e/golden-session.test.ts`, `tests/composition/persistent-tool-registry/*.test.ts`, `tests/support/mcp-stdio.ts`

**Interfaces:**
- Consumes: `SessionHandle`, `SessionPolicy`, `Narration`, `SessionEndResult` and the view types (Task 2); `createCampaignCharacters` (Task 3).
- Produces:
```ts
export type LiveSession = SessionHandle & {
  readonly dataFile: string;
  readonly model: string;
  runOpening(kind: OpeningKind): Promise<Narration>;
  listEvents(limit?: number): ReturnType<Storage['eventLog']['listRecent']>;
  handleInput(input: string): Promise<SessionInputResult>; // transitional, removed in Task 7
};
export function createLiveSession(env: EnvInput, options?: LiveSessionOptions): LiveSession;
```
  - `runSessionOpening` becomes `runOpening` and returns `Narration`. `runSessionWrapUp` is no longer public.
  - `end()` runs the wrap-up, closes the session row in both outcomes, and returns `wrap_up_failed` with the error message when the narration throws. The shell's `endSession` calls it and formats today's text.
  - Each method keeps the event writes of the handler it replaces: `rules_lookup`, `checkpoint_saved`, `campaign_drafted`, the policy events, the turn events.
  - `explainTurn` keeps today's selector rules: `latest`, or a turn id of this session, otherwise `null`. It throws when the campaign row is missing.
  - `getAudit()` returns `collectOwnerAuditEntries([...structured, ...unexplained])`, exactly the entries `/audit` serializes today.

- [ ] **Step 1: Migrate the session tests to the typed methods.** Text assertions become data assertions on the method results and on the events. Event assertions stay as they are. In `tests/support/mcp-stdio.ts`:
  - `importCharacter` uses `session.characters.importTemplate`.
  - `readOwnerAudit` maps `session.getAudit()` the way the audit presenter does: `{ kind, payload, visibility }` for event entries, structured entries as they are.

  In the golden session, `/rules initiative` becomes `expect(session.searchRules('initiative')).toEqual({ title: 'Encounter Flow' })`, and `runSessionOpening` becomes `runOpening`, resolving to `{ text: OPENING_REPLY }`. Its event-kind sequence stays unchanged.
- [ ] **Step 2: Run them.** Expected: FAIL, because the methods do not exist.
- [ ] **Step 3: Implement the handle methods** and convert the command handlers to adapters over them.
- [ ] **Step 4: Run the migrated tests and `tests/use-cases/shell.test.ts`.** Expected: PASS. The shell still works through `handleInput`.
- [ ] **Step 5: Commit** `refactor: typed live-session handle (SW-53)`.

### Task 5: The facade and the onboarding handle (Lane U)

**Files:**
- Create: `src/use-cases/storywarden.ts`, which exports `openStorywarden`; internals go in `src/use-cases/storywarden/` (for example `systems.ts`, `campaigns.ts`, `onboarding.ts`, `session-opening.ts`)
- Modify: `src/use-cases/shell/installed-systems.ts`, `src/use-cases/shell/session-attachment.ts`. Extract the data parts so that both the old shell and the facade use them; the shell keeps formatting until Task 7.
- Test: `tests/use-cases/storywarden.test.ts`

**Interfaces:**
- Consumes: `Storywarden`, `CampaignOnboarding`, `ResumeOutcome`, `SessionOpened`, the result types (Task 2); `createCampaignCharacters` (Task 3); `createLiveSession`, `LiveSession` (Task 4).
- Produces:
```ts
export type StorywardenOptions = ShellOptions; // the same five injection fields
export function openStorywarden(env: EnvInput, options?: StorywardenOptions): Storywarden;
```
  - `createCampaign` validates the name (trimmed, non-empty) and that the system is installed. It creates the campaign and its policy file, as `answerPlayModeStep` does, and returns an onboarding handle. The handle's `characters` has `session: null`.
  - `resumeCampaign`:
    - an unknown id returns `campaign_not_found`;
    - a campaign with no playable character returns `onboarding`;
    - otherwise it opens a session, reusing the open one or creating `Session N+1` with the previous recap and scene carried over, and returns `session` with the opening narration.
  - `startSession()` returns `no_playable_character` when the campaign has none. Otherwise it opens the session the same way, with opening kind `new_session`.
  - When the opening throws, a session row created for it is closed again and the error is rethrown.
  - `dispose()` closes what the facade opened.

- [ ] **Step 1: Write the failing tests.** Inject narration through `runNarration` / `runLifecycleNarration`, as `tests/use-cases/shell.test.ts` does.
  - `it('lists installed systems as summaries')`
  - `it('lists campaigns with their latest session or null')`
  - `it('returns system_not_installed and empty_campaign_name from createCampaign')`
  - `it('creates a campaign with its policy file and returns an onboarding handle')`
  - `it('refuses startSession without a playable character')`
  - `it('starts the first session after a template import during onboarding')` (Review Focus 4: no events before the session; the character is listed in the session)
  - `it('returns campaign_not_found for an unknown id')`
  - `it('resumes into onboarding when the campaign has no playable character')`
  - `it('reuses the open session and opens Session N+1 with the carried-over recap and scene')`
  - `it('closes a session it created when the opening fails, and rethrows')`
  - `it('closes the session on end() even when the wrap-up fails')`
- [ ] **Step 2: Run them.** Expected: FAIL, because `openStorywarden` does not exist.
- [ ] **Step 3: Implement the facade.**
- [ ] **Step 4: Run the new tests and `tests/use-cases/shell.test.ts`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: Storywarden facade with onboarding and session handles (SW-53)`.

### Task 6a: Presenters (Lane T)

**Files:**
- Create: `src/apps/tui/presenters/` (one file per area: `campaigns.ts`, `characters.ts`, `session.ts`, `audit.ts`, `errors.ts`, `messages.ts`)
- Test: `tests/apps/tui/presenters/*.test.ts`

**Interfaces:**
- Consumes: the Task 2 types, through `#use-cases/index.js` only.
- Produces: pure functions returning `string`. Each one's text is copied verbatim from the code named here:

| Function | Text from |
| --- | --- |
| `presentWelcome()`, `presentCampaignHelp()`, constants `CHARACTER_ONBOARDING_MESSAGE`, `NO_ACTIVE_CAMPAIGN_MESSAGE`, `NO_ACTIVE_SESSION_MESSAGE` | `src/use-cases/shell/messages.ts` |
| `presentSystems(SystemSummary[])` | `listSystems` in `shell/installed-systems.ts` |
| `presentCampaigns(CampaignSummary[])` | `listCampaigns` in `shell/campaign-commands.ts` |
| `presentCampaignStatus(campaignId: string, sessionId: string \| null)` | `showCampaignStatus` |
| `presentSessionEnd(SessionEndResult): { gm: string \| null; system: string }`, so the controller can send two replies | `endSession` (spec call: the GM wrap-up, then a system reply `Session ended.`; on failure, `gm: null` and one system reply `GM wrap-up failed: <msg>\n\nSession ended.`) |
| `presentCampaignDrafted(CampaignDraftResult)` | `draftCampaign` |
| `presentCharacterList`, `presentCharacterImported`, `presentDraftStarted`, `presentDraftOutcome`, `presentCharacterExported`, `presentCharacterReloaded` | `live-session/command-handlers/character*.ts`, with the spec's merged wording (`Character draft continued.` when a continued draft has no prompt) |
| `presentRuleHit(RuleHit \| null, query)`, `presentCheckpoint`, `presentPolicyShown`, `presentPolicyDiff(from, to, diff)`, `presentPolicyDraft`, `presentPolicyActivated` | `live-session/command-handlers/{rules,checkpoint,policy}.ts` |
| `presentAudit(AuditEntry[])`, `presentTurnExplanation(TurnExplanationDossier \| null)` | `serializeOwnerAudit`, `serializeTurnExplanation` in `src/domains/audit/` |
| `presentUseCaseError(error: SystemNotInstalled \| EmptyCampaignName \| CampaignNotFound \| NoPlayableCharacter \| NoActiveDraft)` | `Installed system not found: <id>@<version>. Use /systems to list installed systems.`, `Campaign name cannot be empty.`, `Campaign not found: <id>`, `CHARACTER_ONBOARDING_MESSAGE`, `No active character draft.` |
| `presentNoCharacters(action: 'export' \| 'reload')` | `No characters to export.` / `No characters to reload.` |

- [ ] **Step 1: Write the failing tests.** Every presenter needs one case per branch, with the exact expected string. Port the assertions of the `serializeOwnerAudit` tests from `tests/domains/audit/turn-audit.test.ts` into `audit.test.ts` without changing them.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement the presenters.**
- [ ] **Step 4: Run them, then `npm run lint`.** Expected: PASS and clean. Nothing imports from outside `#use-cases/index.js` and `#shared/*`.
- [ ] **Step 5: Commit** `feat: TUI presenters (SW-53)`.

### Task 6b: Commands and the TUI controller (Lane T)

**Files:**
- Create: `src/apps/tui/commands/parse-command.ts` (copy of `src/use-cases/parse-command.ts`), `src/apps/tui/commands/catalog.ts` (copy of `COMMAND_CATALOG` and `CommandSuggestion`, keyed by the TUI `Phase`)
- Create: `src/apps/tui/controller/` (`create-controller.ts`, `state.ts`, `view.ts`, and one router file per state: `routes-idle.ts`, `routes-dialog.ts`, `routes-onboarding.ts`, `routes-session.ts`, `routes-campaign.ts`)
- Test: `tests/apps/tui/commands/*.test.ts` (copy `tests/use-cases/parse-command.test.ts`), `tests/apps/tui/controller/*.test.ts`, with a fake `Storywarden` in `tests/apps/tui/controller/fake-storywarden.ts`

**Interfaces:**
- Consumes: the Task 2 types; the Task 6a presenters.
- Produces:
```ts
export type Reply = { role: 'gm' | 'system'; text: string };
export type Phase = 'idle' | 'campaign_create:system' | 'campaign_create:name' | 'campaign_create:play_mode' | 'campaign_create:character' | 'session';
export type HeaderView = {
  phase: Phase;
  activeCampaign: { id: string; name: string } | undefined;
  activeSession: { id: string; title: string } | undefined;
  systemModule: { id: string; version: string } | undefined;
  playMode: PlayMode | undefined;
  onboardingStep: string | undefined;
};
export type TuiState =
  | { kind: 'idle' }
  | { kind: 'dialog'; step: 'system' }
  | { kind: 'dialog'; step: 'name'; system: SystemSummary }
  | { kind: 'dialog'; step: 'play_mode'; system: SystemSummary; name: string }
  | { kind: 'onboarding'; onboarding: CampaignOnboarding }
  | { kind: 'session'; session: SessionHandle };
export type TuiController = {
  welcome(): Reply;
  submit(line: string): Promise<Reply[]>;
  getView(): HeaderView;
  getAvailableCommands(): CommandSuggestion[];
  dispose(): void;
};
export function createTuiController(storywarden: Storywarden): TuiController;
```
  - Routing order follows today's `createCliShell.handleInput`:
    1. `/systems`;
    2. the dialog or onboarding step;
    3. `/campaign …`;
    4. the session;
    5. otherwise `NO_ACTIVE_SESSION_MESSAGE`.
  - The dialog steps reuse the messages from `campaign-wizard.ts`. The system step checks `<id>@<version>` against `listSystems()`; the play-mode step uses `parsePlayMode`. Then `createCampaign` runs, and on an error its message is shown and the step stays where it is.
  - Onboarding:
    - `/character import|create|choose` uses today's usage line `Usage: /character <import|create|choose>`.
    - Free text gets the active-draft hint or `CHARACTER_ONBOARDING_MESSAGE`.
    - When a character operation makes `hasPlayableCharacter()` true, the controller calls `startSession()`. The replies are the character result (system), then the opening (gm).
    - When the opening throws, the replies are the character result, then `Error: <message>`, and the state becomes `idle` (spec call).
  - Session:
    - `/character`, `/rules`, `/checkpoint`, `/policy`, `/audit` and `/explain-turn` map as in the spec's command table, with today's usage lines.
    - Free text and unknown slash commands go to `runGmTurn` (gm).
    - Everything else is system.
  - `/campaign`:
    - `create` and `resume` answer `A session is already active.` or `Campaign onboarding is already in progress.` outside `idle`. The dialog states count as onboarding.
    - `draft` outside a session answers `No active campaign. Use /campaign resume <campaign-id> first.`
    - `end-session` outside a session answers `No active session.`
    - `status` reads the active handle.
    - No action, or an unknown action, shows the campaign help.
    - After `end-session` the state is `idle`.
  - Arguments are joined with single spaces exactly as the old handlers did (`rest.join(' ').trim()`).
  - `submit` catches any exception. The reply is `Error: <message>` (via `toErrorMessage` from `#shared`), and the state stays as it was before the input, except for the onboarding-opening case above.
  - `getView()` derives the phase and header fields from the state. During onboarding the header shows the campaign and its play mode; during a session it also shows the session title and the system module.

- [ ] **Step 1: Write the failing controller tests against the fake.** Port every flow of `tests/use-cases/shell.test.ts` and `tests/use-cases/shell-view-state.test.ts` into text assertions on `Reply[]` and `getView()`, and add:
  - `it('shows rules, policy and audit results as system replies in a session')` (Review Focus 5)
  - `it('sends free text and unknown slash commands to runGmTurn as gm replies')` (Review Focus 5)
  - `it('shows the campaign help for /campaign foo in a session')` (Review Focus 5)
  - `it('joins multi-word arguments with single spaces')`, covering `/character choose Moss-road caravan child`, `/campaign draft misty vale` and `/policy set a.b some value` (Review Focus 3)
  - `it('answers one Error reply and keeps the state when a use case throws')` (Review Focus 1)
  - `it('returns to idle with the character reply and an Error when the opening after onboarding fails')` (Review Focus 2)
  - `it('returns to idle after end-session and answers No active campaign for status')`
  - `it('answers the usage line for policy diff with non-integer versions without calling the use case')`
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement the parser and catalog copies, the state, the routers and the controller.**
- [ ] **Step 4: Run the `tests/apps/tui/` suite and `npm run lint`.** Expected: PASS and clean.
- [ ] **Step 5: Commit** `feat: TUI command router and controller (SW-53)`.

### Task 7: Switch the TUI to the facade and delete the shell

**Files:**
- Merge: the Lane T branch into the feature branch. Remove its worktree once merged.
- Modify: `src/entrypoints/cli.tsx`: `openStorywarden(env)` → `createTuiController` → `<App controller=… />`; dispose the facade on exit and in `forceExit`. Update the non-TTY message so it no longer names `createCliShell`.
- Modify: `src/apps/tui/app.tsx` (prop `controller: Pick<TuiController, 'welcome' | 'getView' | 'getAvailableCommands' | 'submit' | 'dispose'>`), `hooks/use-submit.ts` (dispatch every `Reply` with its role; no phase guessing; keep the catch for rejections), `hooks/use-messages.ts` (`useWelcomeMessage` takes the controller's `welcome()`), `hooks/use-slash-popup.ts` and `components/header.tsx` (types from the controller and catalog files)
- Delete:
  - `src/use-cases/shell.ts`, `src/use-cases/shell/` (keep only what the facade imports, moved under `src/use-cases/storywarden/`)
  - `src/use-cases/campaign-services.ts`, `src/use-cases/parse-command.ts`, `src/use-cases/command-catalog.ts`
  - `src/use-cases/live-session/command-maps.ts`, `src/use-cases/live-session/command-handlers/`
  - `LiveSession.handleInput`, `SessionInputResult`
  - `serializeOwnerAudit`, `serializeTurnExplanation` (and their exports in `src/domains/audit/index.ts`)
- Modify: `src/use-cases/index.ts`: export the contract, `openStorywarden`, `type StorywardenOptions` and `PLAY_MODES` / `parsePlayMode`, and nothing from the shell.
- Test:
  - Move: `tests/apps/tui/app.test.tsx` and `use-submit.test.tsx` stub the controller.
  - Add: `tests/apps/tui/controller/real-facade.test.ts`, which runs the controller on a real `openStorywarden` with injected narration.
  - Delete: `tests/use-cases/shell.test.ts`, `shell-view-state.test.ts`, `parse-command.test.ts`, the serializer tests in `tests/domains/audit/turn-audit.test.ts`. Their cases now live in Tasks 5, 6a and 6b.

- [ ] **Step 1: Merge Lane T and run the CI set.** Expected: green, because nothing uses the new TUI code yet.
- [ ] **Step 2: Write the failing tests.**
  - `real-facade.test.ts`:
    - `it('creates a campaign through the dialog, imports a character, and opens the session')`, asserting the exact replies and roles end to end;
    - `it('recovers with /campaign resume after the opening fails at the end of onboarding')` (Review Focus 2).
  - Migrate the stubs in `app.test.tsx` and `use-submit.test.tsx`. `use-submit` asserts that a `{ role: 'system' }` reply stays system while a session is active.
- [ ] **Step 3: Rewire the entrypoint and the app, then delete the listed files.** Every remaining text assertion in `tests/` either moves to a presenter or controller test or becomes a data assertion. Before deleting `tests/use-cases/shell.test.ts`, check that each of its cases has a counterpart in Task 5, 6b or 7.
- [ ] **Step 4: Run the CI set and `git grep -n "handleInput\|createCliShell\|serializeOwnerAudit\|SessionInputResult" -- src tests`.** Expected: green, and the grep finds nothing.
- [ ] **Step 5: Launch the TUI once** (`npm run dev` in a TTY) to check that the welcome message, `/systems` and `/campaign list` render. Codex is not logged in here, so GM turns are not live-tested.
- [ ] **Step 6: Commit** `refactor: TUI on the Storywarden facade; remove the text shell (SW-53)`.

### Task 8: Docs, final verification, PR

**Files:**
- Modify: `AGENTS.md`:
  - Key Paths: `src/use-cases/`, `src/apps/tui/`, and the facade's entry point.
  - Layout and Import Rules: the apps rule.
  - The "If you change bootstrap" test list: the new paths.
- Modify: `docs/architecture/invariants.md` (layer table: `apps/<app>/` and `use-cases/`; the apps rule), `docs/architecture/overview.md`, and every doc found by `git grep -ln "src/app/\|src/tui/\|createCliShell\|createLiveSession\|#app/\|#tui/" -- docs ':!docs/superpowers'`.

- [ ] **Step 1: Update the docs.**
- [ ] **Step 2: Run the CI set and compare the test count with the Task 1 baseline.** Expected: green. The count may differ only by tests deleted in Task 7 that have counterparts elsewhere, and by new ones.
- [ ] **Step 3: Commit** `docs: describe use-cases/ and apps/ (SW-53)`.
- [ ] **Step 4: Push the branch and open a PR** titled `refactor: terminal-independent use cases and apps/tui (SW-53)`, with no attribution lines. Set SW-53 to In Review in Linear.
