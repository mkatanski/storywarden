# SW-53: Terminal-independent use cases and `apps/tui`

Linear: [SW-53](https://linear.app/indust-software/issue/SW-53/make-app-independent-of-the-terminal-and-move-presentation-into-tui). Builds on the SW-52 layout (`docs/superpowers/specs/2026-11-27-src-domain-layout-design.md`).

## Intent

The TUI should be a thin layer, and the logic under it should know nothing about the terminal. Today the boundary is `CliShell.handleInput(text) → { output: string }`, so the logic layer parses slash commands, keeps the wizard's prompts, formats help texts, `/audit` and `/explain-turn` output, and the TUI has to guess whether a reply is GM narration or a system message (`src/tui/hooks/use-submit.ts` guesses from the shell phase, so a `/rules` result during a session is shown as a GM message).

A web interface is not planned now, but this change must not close the door to one. That is why the logic layer gets a name that is not "app", why the TUI moves under `apps/`, and why the logic layer stops holding "the active session".

## Decisions made in the conversation

- `src/app/` is renamed to `src/use-cases/`. It exposes typed operations that return plain data and typed errors. It knows no slash syntax and formats no text.
- `src/tui/` moves to `src/apps/tui/`. A future web interface would be `src/apps/web/`, next to it.
- The use-cases API is a **facade with handles** (approach A below).
- What the player sees stays the same, with one exception: where the code has two implementations of the same thing, they are merged and **one** message wins. We do not keep two variants of a message for the sake of it.
- Duplicated logic is removed, not preserved: the character commands of the shell's onboarding and of the live session become one implementation, and so do the two campaign-draft paths.
- Before the first session exists, character operations write no events (as today). The `event_log` schema does not change.
- `/campaign <unknown action>` no longer falls through to the live session (where it drafted a campaign with the unknown word as the theme). It shows the campaign help.
- The campaign creation dialog keeps its text prompts. No new ink widgets.
- Unexpected failures stay exceptions; the TUI shows them as `Error: <message>`, as today.

## Goals

- `use-cases/` exposes typed operations for everything the TUI can do today, returning data and typed errors.
- `apps/tui/` owns command parsing and routing, the command catalog and suggestions, usage messages, presenters that turn results into text, the campaign creation dialog, and the ink components.
- Every reply the TUI shows carries its origin: GM narration or system message.
- Rules stay in `use-cases/` or the domains, for example "a campaign cannot start a session without a playable character" and "ending a session closes it even when the wrap-up narration fails".
- The duplicated character and campaign-draft code is gone.

## Non-goals

- A web interface, an HTTP API, or streaming GM output.
- Persisting in-memory state (the character draft in progress, the dialog step) so that it survives a restart.
- Stateless, id-based operations (approach C).
- New TUI widgets or a different dialog UX.
- The provider-neutral GM port. That is SW-54, and it starts only after SW-53 is merged (decided in the conversation), because both touch `src/app/live-session/gm-runtime.ts` and `src/app/studio.ts`. SW-53 moves those two files to `use-cases/` without changing their content beyond import paths, and moves the `createGmRuntime`, `runNarration` and `runLifecycleNarration` options to `openStorywarden` unchanged. It changes `src/gm/` only where an import path must follow a move. `use-cases/studio.ts` keeps calling the Codex SDK directly; SW-54 deals with it.

## Anti-goals

- Moving the shell into `apps/tui/` unchanged, with the same text-in, text-out logic. The point is a typed seam, not a new folder.
- Rules leaking into the TUI. The TUI decides how to ask and how to show; `use-cases/` decides what is allowed.
- The facade turning into a new "shell" that holds the active campaign and session.

## Constraints

- The SW-52 import rules (`eslint/boundaries.mjs`, `docs/architecture/invariants.md`, `tests/architecture/*`). Relative imports inside one top-level folder, `#` aliases across folders, domains only through their `index.ts`.
- `index.ts` files only re-export.
- typescript-eslint `strictTypeChecked`; no rule disabling, no `any`.
- ESLint caps in `src/`: 150 lines per function, 400 lines per file.
- Verification: `npm run format:check`, `npm run lint`, `npm run check`, `npm test`, `npm run module:check`.
- One pull request for SW-53, squash-merged.

## Approaches

**A. Facade with handles (picked).** `openStorywarden(env, options)` returns a facade for campaign-level operations. Creating or resuming a campaign returns a handle: an onboarding handle while the campaign has no playable character, a session handle once a session is open. The TUI holds which handle is active, the phase and the dialog steps. `use-cases/` has no notion of "the active session". A future web server would keep a map from session id to handle. The cost: the state switching that the shell does today (idle → onboarding → session → idle) moves to the TUI, so the TUI tests change more.

**B. A shell with typed methods.** One object in `use-cases/` keeps the active campaign and session, as `createCliShell` does today, with `createCampaign`, `runGmTurn`, `getAudit` and so on instead of `handleInput`. Smallest diff, and the TUI holds almost no state. Rejected because "one active session per process" stays in the logic layer, and the phase splits between the dialog steps in the TUI and idle/session in `use-cases/`.

**C. Stateless operations with ids** (`runGmTurn({ sessionId, text })`). Rejected: each live session opens its own SQLite connection and builds the campaign runtime, the tool registry and the GM runtime (`src/app/live-session/session-setup.ts`). Rebuilding that on every call is expensive, and the in-progress character draft would have to be persisted. That is building for the web now.

A was picked because `createLiveSession` already behaves like a handle, A keeps the door to a web interface open, and it merges the duplicated character commands by itself.

## Design

### Layout and import rules

- `src/app/` → `src/use-cases/`, alias `#use-cases/*`. `tests/app/` → `tests/use-cases/`.
- `src/tui/` → `src/apps/tui/`, alias `#apps/*`. `tests/tui/` → `tests/apps/tui/`.
- `src/use-cases/index.ts` is the public API of the layer and only re-exports. It exports the facade, the handle types, and every result, error and summary type an app needs, so that apps never import a domain.
- `LAYER_RULES`: `app` becomes `use-cases` with the same allowed folders; `tui` is replaced by `apps: ['use-cases', 'shared']`. `entrypoints` stays `*`.
- Each folder directly under `src/apps/` is one app. Inside an app, imports are relative. An app imports `use-cases/` only through `#use-cases/index.js`, and never imports another app. Mirror how `domains/<d>/` gets one config block per domain in `buildBoundaryConfigs`, and make `tests/architecture/layout.test.ts` require that every folder under `src/apps/` is covered, the same way it requires every domain to be listed.
- `src/entrypoints/cli.tsx` stays. It opens the facade, builds the TUI controller and renders the ink app. Its non-TTY message, which points at `createCliShell`, is updated.

### The use-cases API

Results of operations that can fail in an expected way use the `ok` union the codebase already uses elsewhere:

```ts
type UseCaseResult<T, E extends { kind: string }> =
  | { ok: true; value: T }
  | { ok: false; error: E };
```

Error values are plain data with a `kind` code and the fields a presenter needs (for example `{ kind: 'campaign_not_found', campaignId }`). No error classes cross the seam.

The shape below is the contract. Method and type names are suggestions; the builder may rename them as long as the shape holds.

```ts
openStorywarden(env, options): Storywarden   // options = today's ShellOptions (test injection)

Storywarden
  listSystems(): SystemSummary[]             // id, version, displayName, defaultLocale, supportedLocales
  listCampaigns(): CampaignSummary[]         // id, name, system id@version, playMode, latest session title/status
  createCampaign({ systemId, systemVersion, name, playMode })
    : UseCaseResult<CampaignOnboarding, system_not_installed | empty_campaign_name>
  resumeCampaign(campaignId)
    : Promise<UseCaseResult<
        | { kind: 'onboarding'; onboarding: CampaignOnboarding }
        | { kind: 'session'; session: SessionHandle; opening: Narration },
        campaign_not_found>>
  dispose()

CampaignOnboarding                           // campaign exists, no playable character yet
  campaign: CampaignSummary
  characters: CampaignCharacters             // no session: writes no events
  startSession(): Promise<UseCaseResult<{ session: SessionHandle; opening: Narration },
                                        no_playable_character>>

SessionHandle
  campaign: CampaignSummary
  session: { id; title }
  characters: CampaignCharacters             // with session: events and transactions, as today
  runGmTurn(text): Promise<Narration>
  searchRules(query): RuleHit | null         // still appends rules_lookup
  saveCheckpoint(label): Promise<{ id; label }>
  policy: { show(); diff(from, to); set(path, rawValue); activate(version) }
  getAudit(): OwnerAuditEntry[]              // structured + unexplained owner-audit entries, as today
  explainTurn(selector: 'latest' | string): TurnExplanationDossier | null
  draftCampaign(theme): Promise<CampaignDraftResult>   // appends campaign_drafted
  end(): Promise<{ wrapUp: Narration } | { wrapUpFailed: string }>   // closes the session either way

CampaignCharacters
  list(): CharacterSummary[]
  hasPlayableCharacter(): boolean
  activeDraft(): CharacterDraftView | null   // currentStepId, nextPrompt
  importTemplate(templateId): { characterId }
  startDraft(seedPrompt): Promise<CharacterDraftView>
  choose(selection): Promise<UseCaseResult<
    | { status: 'continued'; draft: CharacterDraftView }
    | { status: 'completed'; characterId },
    no_active_draft>>                        // applyChoice, falling back to applyValue, as today
  exportFirst(): UseCaseResult<{ characterId; filePath }, no_characters>
  reloadFirst(): UseCaseResult<{ characterId; displayName }, no_characters>
```

`Narration` is `{ text: string }`, so the TUI knows the reply is GM narration by its type.

`CampaignCharacters` is built once per campaign from the campaign runtime, with an optional session context (`sessionId`, event log, tool context, transaction). With a session it writes `character_imported`, `character_created`, `character_exported`, `character_reloaded`, `character_state_reconciled` and `character_creation_started` inside the same transactions as today. Without one it writes no events. This replaces both `src/app/shell/character-onboarding.ts` and `src/app/live-session/command-handlers/character*.ts`, and `src/app/campaign-services.ts` goes away with them.

The session handle replaces what `createLiveSession` returns (`handleInput`, `runSessionOpening`, `runSessionWrapUp`, `listEvents`). A lower-level way to open a session handle directly, with the defaults `createLiveSession` uses today (default campaign id, `campaigns.ensure`), stays exported for tests that build a session without the facade: the golden session, `tests/composition/persistent-tool-registry/*`, `tests/support/mcp-stdio.ts`. `listEvents` can stay on it for those tests.

`resumeCampaign` keeps today's rules: an unknown id is `campaign_not_found`; a campaign without a playable character returns an onboarding handle; otherwise it reuses the open session or opens the next one, carrying over the previous recap and scene, and runs the opening narration (`src/app/shell/session-attachment.ts`). If the opening fails, a session opened for it is closed again and the error is thrown.

`createCampaign` creates the campaign and its policy file and returns the onboarding handle (`src/app/shell/campaign-wizard.ts`, `answerPlayModeStep`). `use-cases/` exports the valid play modes so the TUI can parse the dialog answer.

### The TUI

`src/apps/tui/` gets, next to its ink components and hooks:

- **Commands:** the parser (today `src/app/parse-command.ts`), the command catalog keyed by TUI phase (today `src/app/command-catalog.ts`), and a router that maps the TUI state and a parsed command to a use-case call and a presenter.
- **A controller:** a plain TypeScript object, no React, created from the facade. It holds the TUI state: the dialog step and the answers collected so far, and the active onboarding or session handle. It exposes `submit(line): Promise<Reply[]>`, the header view, the available commands and the welcome reply. `Reply` is `{ role: 'gm' | 'system'; text: string }`. `submit` returns a list because one input can produce several replies (see below). Exceptions from use cases become one `Error: <message>` system reply. The React app holds the controller in place of `CliShell`.
- **Presenters:** pure functions from use-case data to text. Every player-facing string now in `src/app/shell/messages.ts`, `src/app/shell/*`, `src/app/live-session/command-handlers/*` and the audit serializers moves here, unchanged except where a duplicate is merged.
- `use-submit.ts` stops guessing the role from the phase and uses `Reply.role`.

The TUI owns these interaction rules, because they are about what the one terminal is doing, not about the game: only one onboarding or session at a time (`A session is already active.`, `Campaign onboarding is already in progress.`), usage messages for missing arguments, parsing `<system-id>@<version>`, and checking the chosen system against `listSystems()` at the system step so the error still comes right away. `createCampaign` validates again; that is the rule.

The phase and header stay as they are: `idle`, `campaign_create:system|name|play_mode|character`, `session`, with the same header fields, now derived from the controller state and the active handle.

### Command mapping

| Input today | Use case | Text |
| --- | --- | --- |
| `/systems` | `listSystems()` | unchanged |
| `/campaign` (no action), `/campaign <unknown>` | none | campaign help |
| `/campaign list` | `listCampaigns()` | unchanged |
| `/campaign create` + dialog answers | `listSystems()`, then `createCampaign(...)` | unchanged prompts |
| `/campaign resume <id>` | `resumeCampaign(id)` | onboarding message or the GM opening |
| `/campaign status` | none, from controller state | unchanged |
| `/campaign end-session` | `session.end()` | wrap-up or `GM wrap-up failed: …`, then `Session ended.` |
| `/campaign draft <theme>` | `session.draftCampaign(theme)` | `Campaign drafted: <title>` |
| `/character …` during onboarding or a session | `handle.characters.*` | merged, see below |
| `/rules <query>` | `session.searchRules(query)` | unchanged, system role |
| `/checkpoint <label>` | `session.saveCheckpoint(label)` | unchanged |
| `/policy show\|diff\|set\|activate` | `session.policy.*` | unchanged |
| `/audit` | `session.getAudit()` | unchanged (`serializeOwnerAudit` moves to a presenter) |
| `/explain-turn [latest\|<id>]` | `session.explainTurn(selector)` | unchanged (`serializeTurnExplanation` moves to a presenter) |
| free text in a session | `session.runGmTurn(text)` | GM role |
| `/quit` | none | handled in the TUI, as today |

`serializeOwnerAudit` and `serializeTurnExplanation` leave `src/domains/audit/`. The domain keeps `collectOwnerAuditEntries` and `buildTurnExplanationDossier`. Their tests in `tests/domains/audit/turn-audit.test.ts` move to the presenter tests.

### Intended changes in what the player sees

1. **Merged character messages.** Onboarding said `Character imported.` and `Character draft completed.`; the session said `Character imported: <id>` and `Character draft completed: <id>`. The session wording wins for these. When a draft step has no next prompt, onboarding said `Character draft continued.` and the session said `Character draft completed.` although the draft is not finished; `Character draft continued.` wins.
2. **Onboarding completion.** When a character operation during onboarding produces the first playable character, the TUI shows the character result as a system reply, then calls `startSession()` and shows the opening as a GM reply. Today only the opening is shown.
3. **System replies in a session.** `/rules`, `/policy`, `/audit`, `/explain-turn`, `/checkpoint`, `/character` and `/campaign` results during a session show as system messages, not GM messages. Only `runGmTurn`, the opening and the wrap-up are GM narration.
4. **`/campaign <unknown>`** shows the campaign help instead of drafting a campaign.
5. **`campaign_drafted`.** Drafting a campaign in a session now always appends `campaign_drafted`. Today the path players actually hit (`/campaign draft` in the shell) does not.

### Calls made by the design author, not agreed in the conversation

- The parent folder is named `apps/` (the conversation agreed on a parent folder, not on its name).
- Apps see only `#use-cases/index.js`, so `use-cases/` re-exports every type an app needs and apps never import a domain.
- The TUI's state machine lives in a React-free controller, so text-level tests do not need ink.
- `/campaign draft` is available only during a session, as the command catalog already advertises. Today it also works during character onboarding and after `/campaign end-session`, because the shell checks only for an active campaign id.
- After `/campaign end-session` the TUI returns to `idle` and forgets the campaign: the header shows no campaign and `/campaign status` answers `No active campaign…`. Today the shell keeps the campaign id after the session ends.
- An unknown slash command during a session still goes to the GM as player text, as today (`findCommandHandler` returns null for it). Outside a session it still answers `No active session…`.
- Onboarding completion shows the character result and then the opening (change 2 above).
- **A failed session opening** (on `/campaign resume`, or when onboarding finishes) leaves the TUI in `idle` with no campaign, the same state as after `/campaign end-session`. The replies are the character result, when there is one, followed by `Error: <message>`. The player retries with `/campaign resume <campaign-id>`, which now works: onboarding is gone and the campaign has a playable character. In `use-cases/`, a session opened for the failed opening is closed again, as today. Today's shell keeps the campaign id after the failure; the "does not leave the shell half-attached" test keeps its point (no session attached, the new session closed) in the use-cases and controller tests.
- **`/character` during onboarding** keeps today's subcommands: `import`, `create`, `choose`, with today's usage line `Usage: /character <import|create|choose>`. In a session the full set and its usage line stay. The usage line follows the phase's command catalog, which does not change. `CampaignCharacters` still offers every operation in both handles; the TUI decides what to expose.

## Tests

The 14 or so test files that drive the shell or the live session with text split in two:

- `tests/use-cases/` asserts data: facade and handle results, typed errors, events written, sessions opened and closed. Today's `tests/app/live-session/*` and the data half of `tests/app/shell.test.ts` go here.
- `tests/apps/tui/` asserts text: presenter tests (one per presenter, covering every string), and controller tests that drive `submit(line)` through the dialog, onboarding and a session with a facade built on injected narration, which replaces the text half of `tests/app/shell.test.ts` and `tests/app/shell-view-state.test.ts`. `app.test.tsx` and `use-submit.test.tsx` stub the controller instead of `CliShell`.
- `tests/e2e/golden-session.test.ts` calls the session handle (`runGmTurn`, `searchRules`, `saveCheckpoint`, `getAudit`) and asserts data. Its event-kind sequence assertion stays as it is.
- `tests/composition/persistent-tool-registry/*`, `tests/mcp/server-stdio.test.ts` and `tests/support/mcp-stdio.ts` use handle operations instead of `handleInput('/character import …')` and parsing `Audit: …` text.

Coverage that exists today must survive the split; nothing is dropped because it moved.

## Docs to update

`AGENTS.md` (Key Paths, Layout and Import Rules, and the "if you change bootstrap" test list), `docs/architecture/invariants.md` (layer table and the apps rule), `docs/architecture/overview.md`, and any other doc under `docs/` (outside `superpowers/`) that names `src/app/`, `src/tui/`, `createCliShell` or `createLiveSession`.

## Left to the builder

- Exact names of the facade, handle methods and result types, and the internal folder layout of `use-cases/` and `apps/tui/`, within the line caps.
- Whether the facade shares one `Storage` across onboarding, sessions and the studio instead of each opening its own connection as today. Allowed, not required.
- How the work is staged into commits, and whether it is split across parallel agents.
- The granularity of presenters and of the router.
