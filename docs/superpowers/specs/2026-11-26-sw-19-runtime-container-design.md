# SW-19: One Runtime Container Instead of Duplicated Wiring

- Issue: [SW-19](https://linear.app/indust-software/issue/SW-19/one-runtime-container-instead-of-duplicated-wiring)
- Date: 2026-11-26
- Status: approach 1 (two-level container) chosen; reviewed by a builder check; waiting for the user's approval
- Related: SW-20 (tool contracts, done), SW-21 (stdio MCP test, done), SW-22 (break up giant functions)

## Intent

Four places build the same runtime objects:

- `createLiveSession` in `src/app/bootstrap.ts`, for the in-process session.
- `createPersistentToolRegistry` in `src/engine/persistent-tool-registry.ts`, for the MCP server process that Codex launches.
- `createCampaignServices` in `src/app/campaign-services.ts`, for character onboarding in the shell before any session exists.
- `createExampleRuntime` in `src/modules/examples.ts`, for running a module's authoring examples against an in-memory database.

The first two are almost line for line the same, down to the `ToolContext` literal and the startup reconciliation loop. The other two build subsets of the same graph. The character scope check exists in about seven copies. A fix to one copy has to be repeated in the others, and the copies drift.

After this change every repository and every runtime service is constructed in exactly one place. The three entry points ask a shared container for them and keep only what is genuinely theirs. The user's priority: as little repeated code as possible, and code that reads clearly.

## Goals

- Every repository, service, and the `ToolContext` is constructed in one place, `src/runtime/`.
- `createLiveSession`, `createPersistentToolRegistry`, `createCampaignServices`, and `createExampleRuntime` all use it.
- The character scope rule (`campaignId`, `systemModuleId`, `systemModuleVersion` must match) is written once.
- Construction has no side effects beyond opening and migrating the database. Startup work (rules indexing, character reconciliation, narrative-influence draining) is an explicit step that each entry point calls.
- All existing tests pass unchanged. New tests cover the new modules.

## Non-goals

- Breaking up `createLiveSession`'s command loop, context assembly, or turn handling (SW-22).
- Changing tool contracts, domain services, or `ToolContext`'s shape.
- Enforcing scope beyond what the code does today (SW-27).
- `src/app/shell.ts` and `src/app/studio.ts` keep opening their own database and building their own repositories. They build no runtime services.
- Changing what module examples check or how they report results.

## Anti-goals

- A container that builds services lazily behind getters. It hides construction order and dependencies.
- Session-only members typed `X | undefined` so that onboarding can share one flat container.
- The MCP server starting to drain pending narrative influences. It runs while a live turn is in progress and could finalize influences before the GM finishes the turn.
- Any change a test can observe.

## Current state

Line numbers are as of `main` at `925c86e`.

- `bootstrap.ts:335-811` and `persistent-tool-registry.ts:132-579` build the same repositories and services, then one `ToolContext` each. Both run the same startup reconciliation loop (`bootstrap.ts:902-940`, `persistent-tool-registry.ts:594-632`).
- `campaign-services.ts:27-118` builds repositories, `advancementDerivedStateService`, `ownedRuntimeCollections` (without validators), `projectionService`, `characterService`, and `creationService`, plus its own scope check that also requires `kind === 'player'`.
- `examples.ts:736-915` opens an in-memory database, creates a campaign, a session, and a turn, seeds the example's characters, and builds `projectionService`, `resourceService`, `effectService`, `recoveryService`, the cadence projector and `cadenceService`, and `resolutionService`. It reconciles the seeded characters (projection only, no events, no derived-state repair). Its cadence lists character ids in the example file's order, its event metadata is the fixed turn, and its resolution looks up characters without a scope check and never encounter entities.
- Copies of the scope check: `getScopedRuntimeCharacter` (throws) and `getScopedResolutionCharacter` (returns `null`) in both files, `isScopedCharacter` in all three files, the system filter inside both startup loops, `getFirstRuntimeCharacterId` in bootstrap, and `assertScopedCharacter` in `src/tools/support/scope.ts:9-22`, which six tool modules use through `assertScopedCharacter`, `assertScopedSubject`, and `assertScopedCollectionOwner`.
- Other duplicates: the `ownedRuntimeCollectionsLookup` option type (bootstrap and registry), `toDirectoryUrl` (bootstrap and registry), `SYSTEMS_ROOT` (bootstrap and campaign-services), `reconciliationChanged` (bootstrap and registry), `createDatabase` plus `runMigrations` (all three plus the transcript session), and `loadSystemModule(pathToFileURL(resolveContainedPath(...)))` (bootstrap twice, registry, campaign-services, `src/mcp/server.ts`).
- `assertContainedSystemPath` in the registry is a copy of the lexical half of `resolveContainedPath` in `src/modules/module-root.ts`, called earlier so that an escaping path fails before anything else.

Differences between the bootstrap and registry copies:

| Concern | `createLiveSession` | `createPersistentToolRegistry` |
|---|---|---|
| Campaign and session rows | creates them (`ensure`) | requires them and checks the pin and ownership |
| Turn metadata for events | in-memory `activeRuntimeTurnMetadata` | read from `--turn-context-file` on each call |
| `turnContextAvailable` | `true` | `turnContextFile !== undefined` |
| `saveCheckpoint` with a missing session | uses an empty recap | throws `Missing session` |
| Pending narrative influences at startup | drained | not drained |
| Startup order | reconcile, then `indexPack` | `indexPack`, then reconcile |
| Extra services | turns, policy, creation, narrative context, studio | none |

## Approaches considered

1. **Two-level container (chosen).** `createCampaignRuntime` builds everything that needs only a campaign and its pinned system. `createSessionRuntime` adds what needs a session: cadence, `saveCheckpoint`, and `ToolContext`. Onboarding uses the first level; the live session and the MCP server use both. Costs one extra call; the seam matches reality, because a campaign exists before its sessions.
2. **One flat `createRuntimeContainer` with optional `sessionId`.** Onboarding has no session, so session members would be `X | undefined` everywhere, or onboarding would pass a fake session id. Both read worse.
3. **Lazy container with getters.** Each consumer builds only what it touches, but construction order and dependencies hide behind getters. Rejected because it works against readability.

The user chose approach 1.

## Design

New module folder `src/runtime/`. `index.ts` only re-exports.

### Storage

`openStorage(dataFile)` in `src/runtime/storage.ts`:

- calls `createDatabase` and `runMigrations`;
- returns `db`, `dataDir` (`path.dirname(dataFile)`), `transaction`, `repos`, and the database-level services `rules` (`createRulesService`), `eventLog`, and `checkpoints` (`createCheckpointService`);
- `repos` holds every repository the entry points create today: campaigns, characters, characterDerivedState, encounterEntities, ownedItems, preparedPowers, runtimeSubjectResources, runtimeSubjectEffects, progression, cadenceState, sessions, turns, explanations, narrativeRefs, pendingNarrativeInfluences, relationships, narrativeConsequences, narrativeThreads, policyVersions.

Entry points open storage first because each of them reads or writes campaign and session rows before the runtime exists.

### Character scope

The rule itself is one pure predicate, `isCharacterInScope(character, scope)`, in `src/characters/scope.ts`, where `scope` is `{ campaignId, systemModuleId, systemModuleVersion }`. It lives below both `src/tools/` and `src/runtime/` and imports from neither, because `src/runtime/` already imports from `src/tools/` and the tools must call the rule too. `assertScopedCharacter` in `src/tools/support/scope.ts` calls it; its signature, message, and callers stay as they are, so `ToolContext` does not change. (Author's call, following the user's priority on removing repetition.)

`createCharacterScope({ characters, campaignId, systemModuleId, systemModuleVersion })` in `src/runtime/character-scope.ts` builds on the predicate:

- `includes(character)`: type guard; `true` when the record exists and `isCharacterInScope` holds.
- `find(id)`: the scoped character or `null`.
- `require(id)`: the scoped character, or throws `Character not found: <id>`.
- `list()`: scoped characters in `characters.listByCampaign` order.
- `listSummaries()`: scoped summaries in `characters.listSummaries` order.
- `listPlayableSummaries()`: `listSummaries()` filtered to `kind === 'player'`.

It replaces every copy listed under Current state.

### Campaign runtime

`createCampaignRuntime(storage, input)` in `src/runtime/campaign-runtime.ts`.

Input:

- `campaign`: `{ id, systemModuleId, systemModuleVersion }`;
- `system`: the loaded, pinned `LoadedSystemModule`;
- optional `advancementDerivedStateLookup`, `ownedRuntimeCollectionsLookup`, `generateCharacterSuggestion`.

The file exports the `OwnedRuntimeCollectionsLookup` type; bootstrap and the registry import it instead of declaring their own.

It builds, in dependency order, the objects both files build today: `characterScope`, `rulesPack`, `advancementDerivedStateService`, `projectionService`, `resourceStateService`, `effectStateService`, `recoveryService`, `ownedRuntimeCollections` (with the lookup validators), `entityInstantiation`, `characterService`, `creationService`, `narrativeStateService` (with its ref resolver), `narrativeContextService`, and `resolutionService`. It also keeps `storage`, `campaign`, `system`, and the lookups. It writes nothing and indexes nothing.

The body is split into small builders, one per domain (character state, owned collections and entities, characters, narrative, resolution), so no single function carries the whole graph.

`assertAdvancementDerivedStateLookupConfigured` stays in the entry points that call it today, so its error message keeps naming `createLiveSession` or `createPersistentToolRegistry`, and onboarding behaves as before.

### Session runtime

`createSessionRuntime(campaignRuntime, { sessionId, getEventMetadata, turnContextAvailable })` in `src/runtime/session-runtime.ts` builds:

- the cadence projector and `cadenceService`, with the system's cadence definitions or the empty default;
- `saveCheckpoint(label)`, the registry's version: throws `Missing session` when the row is missing, and lists characters through the scope;
- the one `ToolContext` that both callers build today.

It returns those plus `sessionId` and the campaign runtime.

`runSessionStartup(sessionRuntime)` in the same file:

1. indexes the system's rules pack;
2. in one transaction, for each character from `characterScope.list()`, rebuilds stale derived state, reconciles character state with trigger `startup`, and appends `character_state_reconciled` when something changed.

`reconciliationChanged` and the runtime-collections view used by derived-state repair move here and exist once.

### Entry points

`createPersistentToolRegistry` keeps its name, file, options, and error messages.

1. Check the system path lexically (see Shared helpers), as today, before anything else.
2. `openStorage(dataFile)`.
3. Require the campaign and check its pin, then require the session and check its campaign, with today's messages.
4. Load the pinned system and assert the advancement lookup.
5. `createCampaignRuntime`, then `createSessionRuntime` with `getEventMetadata` reading the turn context file and `turnContextAvailable: turnContextFile !== undefined`.
6. `runSessionStartup`, then `createToolRegistry(toolContext)`.

`readTurnContextMetadata` stays in this file.

`createLiveSession` keeps everything that is only its own: campaign and policy-file creation, session creation and the default scene, prompt and policy loading per turn, `policyService`, turns, studio, `activeRuntimeTurnMetadata`, the command loop, and narration. Its wiring becomes:

1. `openStorage(dataFile)` replaces the database and repository lines.
2. Ensure campaign, policy file, and runtime resources as today, then assert the advancement lookup.
3. `createCampaignRuntime` with the campaign, the initially loaded system, and the session's lookups and suggestion callback.
4. Ensure the session and scene as today.
5. `createSessionRuntime` with `getEventMetadata: () => activeRuntimeTurnMetadata ?? undefined` and `turnContextAvailable: true`.
6. Drain pending narrative influences for the session, then `runSessionStartup`.

`getFirstRuntimeCharacterId` and `getCharacterDisplayName` use the scope.

`createCampaignServices` keeps its exported name, input, and return shape, so `src/app/shell.ts` does not change. It opens storage, requires the campaign, loads the pinned system, calls `createCampaignRuntime`, and returns `campaign`, `characterService`, `creationService`, and `listPlayableCharacters` (the scope's `listPlayableSummaries`).

`createExampleRuntime` keeps its signature and its `ExampleRuntime` return shape, so the rest of `examples.ts` does not change. Its wiring becomes:

1. `openStorage(':memory:')`; on failure the database is closed, as today.
2. Create the campaign, session, and turn and seed the characters, as today (the character schema validator stays here).
3. `createCampaignRuntime` with the module as the pinned system and no lookups, then `createSessionRuntime` with `getEventMetadata` returning the fixed turn and `turnContextAvailable: true`.
4. Reconcile the seeded characters with the campaign runtime's `projectionService`, as today. It does not call `runSessionStartup`: examples never indexed rules, repaired derived state, or appended reconciliation events, and derived-state repair needs a lookup that examples do not have.
5. Return the runtime's services under the existing `ExampleRuntime` names.

`createTranscriptSession` switches to `openStorage(':memory:')` and the shared system loader. Nothing else in it changes.

`src/mcp/server.ts` uses the shared system loader.

### Shared helpers

- `loadPinnedSystemModule(systemsRoot, systemModuleId, systemModuleVersion)` next to `loadSystemModule` in `src/modules/module-loader.ts`: `loadSystemModule(pathToFileURL(resolveContainedPath(...)))`. It replaces the inline copies. Bootstrap's `loadCampaignRuntimeResources` uses it too.
- `resolveContainedPath` is split so its lexical check is exported on its own (for example `assertContainedSegments(rootDir, ...segments)`). The registry calls it first, and its private copy is deleted.
- One systems-root constant exported from `src/modules/module-root.ts` replaces the copies in bootstrap and campaign-services. `src/gm/codex-gm.ts`, `src/app/shell.ts`, and `src/module-check-cli.ts` keep theirs; their forms differ (URL, or no trailing slash) and some are visible to tests.
- `toDirectoryUrl` stays only in bootstrap, which still needs it for policy and prompt directories.

### Intentional unifications

None of these can be observed through the public entry points today.

- The live session's `saveCheckpoint` throws `Missing session` if the session row is missing. The live session creates the row at boot and nothing deletes it.
- The live session indexes the rules pack before startup reconciliation instead of after. Reconciliation reads no rules (`runtime-repair.ts` and `projection-service.ts` import nothing from `src/rules/`).
- The registry checks the system path before opening the database instead of right after. The error message is the same; on an escaping path the database file is no longer created.
- The registry's `saveCheckpoint` takes the campaign id from the scope instead of the session row. They are equal, because the registry checks session ownership at startup.
- Onboarding's owned-collections service gets the same validator wiring as the session's. The shell never passes `ownedRuntimeCollectionsLookup`, so no validators are attached, as today.
- Module examples see characters the way the runtime does. Cadence lists character ids in repository order (`created_at, id`) instead of example-file order; the order only drives per-character effect expiry when time advances. Resolution applies the scope check, which every seeded character passes, and can also resolve active encounter entities, which examples never create. Examples should exercise the real runtime wiring, so this is the intended direction (author's call). `npm run module:check` and `tests/modules/examples.test.ts` must pass unchanged; if a bundled example depends on file order, the builder stops and reports it instead of adding an override.

## Testing

- These suites pass with no edits: `tests/app/live-session.test.ts`, `tests/app/shell.test.ts`, `tests/engine/persistent-tool-registry.test.ts`, `tests/mcp/server.test.ts`, `tests/mcp/server-stdio.test.ts` (including the `tools/list` snapshot), `tests/gm/codex-gm.test.ts`, `tests/tools/*.test.ts`, `tests/modules/*.test.ts`.
- New `tests/characters/scope.test.ts` for the predicate: match, and mismatch on each of the three fields. `tests/tools/support/scope.test.ts` passes with no edits.
- New `tests/runtime/character-scope.test.ts`: `require` message, `null` from `find`, playable filter, and ordering.
- New `tests/runtime/campaign-runtime.test.ts`: on a temp database with a campaign and no session, `createCampaignRuntime` builds and writes nothing (no events, no rules index rows, no reconciliation rows), and its character service works, which is the onboarding path.
- `runSessionStartup` is covered by the existing startup-reconciliation tests in both live-session and registry suites.
- Duplication check during review: `src/app/bootstrap.ts`, `src/app/campaign-services.ts`, `src/engine/persistent-tool-registry.ts`, and `src/modules/examples.ts` call no repository factory and no service factory the container builds. Bootstrap still builds its own policy service, studio, and GM runtime; examples still build the character schema validator.
- Before completion: `npm run format:check`, `npm run lint`, `npm run check`, `npm test`, `npm run module:check`.

## Delivery

- Branch `feature/sw-19-one-runtime-container-instead-of-duplicated`, one squash-merged pull request titled `refactor: build runtime services once in a shared container (SW-19)`.
- Suggested commit order, each green: storage, scope, and shared helpers with tests; campaign and session runtime with tests; switch the registry; switch bootstrap; switch campaign-services and the transcript session; switch module examples; docs.
- Docs to update: `AGENTS.md` key paths (add `src/runtime/`, reword the registry line), `docs/architecture/overview.md` (add `src/runtime/` to the deterministic engine), `docs/codex-runtime-notes.md` (who builds `ToolContext`), and the doc comment on `ToolContext` in `src/tools/context.ts`.

## Left to the builder

- The exact split of `createCampaignRuntime` into domain builders, and member names.
- Whether the session runtime nests the campaign runtime or spreads it.
- Whether `openStorage` returns repositories nested under `repos` or flat.
- The name of the exported lexical containment check.
