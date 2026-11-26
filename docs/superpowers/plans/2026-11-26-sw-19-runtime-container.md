# SW-19 Runtime Container Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build every repository, runtime service, and the `ToolContext` once, in `src/runtime/`, and make the live session, the MCP tool registry, shell onboarding, and module examples use it.

**Architecture:** `openStorage` opens and migrates the database and builds all repositories. `createCampaignRuntime` builds everything that needs only a campaign and its pinned system. `createSessionRuntime` adds cadence, `saveCheckpoint`, and `ToolContext`. `runSessionStartup` is the explicit startup step. The character scope rule is one predicate in `src/characters/scope.ts`.

**Tech Stack:** TypeScript (ESM, `.js` import suffixes), better-sqlite3, vitest, ESLint `strictTypeChecked`, Prettier.

**Spec:** `docs/superpowers/specs/2026-11-26-sw-19-runtime-container-design.md`

## Global Constraints

- No `any`. Use a precise type, a generic, or at worst `unknown`.
- Never disable ESLint rules, globally or per line. Fix the type or the code.
- `index.ts` files only re-export. No logic in them.
- `src/runtime/` imports only types from `src/modules/`. `src/modules/validation.ts` imports `src/modules/examples.ts`, which will import `src/runtime/`, so a value import from `src/modules/` would create a cycle.
- `ToolContext`'s shape in `src/tools/context.ts` does not change.
- These existing test files pass with no edits: `tests/app/*.test.ts`, `tests/engine/persistent-tool-registry.test.ts`, `tests/mcp/*.test.ts` (including `tests/mcp/__snapshots__/tools-list.json`), `tests/gm/codex-gm.test.ts`, `tests/tools/**/*.test.ts`, `tests/modules/*.test.ts`.
- These error messages stay byte for byte: `Missing campaign: <id>`, `Campaign <id> is pinned to <m>@<v>, but registry requested <m>@<v>`, `Missing session: <id>`, `Session <id> belongs to campaign <c>, but registry requested campaign <c>`, `Character not found: <id>`, `Resolved module root path "<p>" escapes systems root "<root>"`, and the `advancementDerivedStateLookup is required when <consumer> loads ...` message with consumer `createLiveSession` or `createPersistentToolRegistry`.
- Commit messages carry no trailer and no attribution of any kind. Work stays on `feature/sw-19-one-runtime-container-instead-of-duplicated`; never push to `main`.
- Run a single test file with `./node_modules/.bin/vitest run <path>`.

## Review Focus

1. The MCP server is spawned while a live turn is in progress. Its startup must not drain or touch pending narrative influences; only the live session drains. Pinned in Task 4.
2. A character in the same campaign but pinned to another module version (after an upgrade) must stay invisible to tools, resolution, cadence, startup reconciliation, and the onboarding list. Pinned in Tasks 1, 3, and 4.
3. The live session builds the runtime before any turn starts. Events must carry the turn metadata current *at append time*, not at construction time. Pinned in Task 4.
4. A path-escaping `--system-id` given to the MCP server must fail with `escapes systems root` before the database file is created. Pinned in Task 5.
5. Onboarding runs before the campaign has any session. The campaign runtime must build and serve characters with no session row. Pinned in Task 3.

---

### Task 1: One character scope predicate

**Files:**
- Create: `src/characters/scope.ts`
- Modify: `src/tools/support/scope.ts:9-22`
- Test: `tests/characters/scope.test.ts`

**Interfaces:**
- Produces:
  - `export type ScopeCoordinates = { campaignId: string; systemModuleId: string; systemModuleVersion: string }`
  - `export function isCharacterInScope<T extends ScopeCoordinates>(character: T | null | undefined, scope: ScopeCoordinates): character is T`

- [ ] **Step 1: Write the failing test** in `tests/characters/scope.test.ts`, using `expect` from `../support/expect.js` like the other suites.
  - `it('accepts a character with matching campaign and module coordinates')`: `isCharacterInScope({ id: 'pc-1', ...scope }, scope)` is `true`, where `scope = { campaignId: 'campaign-1', systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }`.
  - `it.each` over `campaignId: 'campaign-2'`, `systemModuleId: 'other-module'`, `systemModuleVersion: '9.9.9'`: one field changed, result is `false`.
  - `it('rejects a missing character')`: `null` and `undefined` give `false`.

- [ ] **Step 2: Run the test and confirm it fails**

Run: `./node_modules/.bin/vitest run tests/characters/scope.test.ts`
Expected: FAIL, cannot resolve `src/characters/scope.js`.

- [ ] **Step 3: Implement `isCharacterInScope` in `src/characters/scope.ts`.** The file imports nothing.

- [ ] **Step 4: Make `assertScopedCharacter` in `src/tools/support/scope.ts` call `isCharacterInScope(character, ctx)`.** Signature, message, and the other two functions stay as they are.

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `./node_modules/.bin/vitest run tests/characters/scope.test.ts tests/tools/support/scope.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/characters/scope.ts src/tools/support/scope.ts tests/characters/scope.test.ts
git commit -m "refactor: write the character scope rule once (SW-19)"
```

### Task 2: Shared system-path and module-loading helpers

**Files:**
- Modify: `src/modules/module-root.ts`, `src/modules/module-loader.ts`, `src/mcp/server.ts:107-111`
- Test: `tests/modules/module-loader.test.ts` (add cases at the end; it is a module test, which may gain tests)

**Interfaces:**
- Produces:
  - `export const DEFAULT_SYSTEMS_ROOT: string` in `module-root.ts`: `fileURLToPath(new URL('../../systems/', import.meta.url))`.
  - `export function assertContainedSegments(rootDir: string, ...segments: string[]): void` in `module-root.ts`: the lexical half of `resolveContainedPath`. It throws the existing `escapes systems root` message and reads only `rootDir` from disk.
  - `export function loadPinnedSystemModule(systemsRoot: string, systemModuleId: string, systemModuleVersion: string): LoadedSystemModule` in `module-loader.ts`: `loadSystemModule(pathToFileURL(resolveContainedPath(systemsRoot, systemModuleId, systemModuleVersion)))`.

- [ ] **Step 1: Write the failing tests**
  - `it('rejects escaping segments lexically without resolving the target')`: with `DEFAULT_SYSTEMS_ROOT`, `assertContainedSegments(root, '..', 'x')` throws `/escapes systems root/`, and `assertContainedSegments(root, 'missing-system', '1.0.0')` does not throw, although that directory does not exist.
  - `it('loads a pinned module by id and version')`: `loadPinnedSystemModule(DEFAULT_SYSTEMS_ROOT, 'example-fantasy', '0.2.0')` returns `id === 'example-fantasy'` and `version === '0.2.0'`.
  - `it('refuses a pinned module outside the systems root')`: `loadPinnedSystemModule(DEFAULT_SYSTEMS_ROOT, '..', 'src')` throws `/escapes systems root/`.

- [ ] **Step 2: Run them and confirm they fail**

Run: `./node_modules/.bin/vitest run tests/modules/module-loader.test.ts`
Expected: FAIL on the missing exports.

- [ ] **Step 3: Add the three exports.** `resolveContainedPath` calls `assertContainedSegments` for its first check and keeps its realpath check.

- [ ] **Step 4: Switch `startMcpServer` in `src/mcp/server.ts` to `loadPinnedSystemModule(options.systemsRoot, options.systemId, options.systemVersion)`** and drop its now-unused imports.

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `./node_modules/.bin/vitest run tests/modules tests/mcp`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/modules/module-root.ts src/modules/module-loader.ts src/mcp/server.ts tests/modules/module-loader.test.ts
git commit -m "refactor: share pinned system loading and path containment helpers (SW-19)"
```

### Task 3: Storage, character scope, and campaign runtime

**Files:**
- Create: `src/runtime/storage.ts`, `src/runtime/character-scope.ts`, `src/runtime/campaign-runtime.ts`, `src/runtime/index.ts`
- Test: `tests/runtime/storage.test.ts`, `tests/runtime/character-scope.test.ts`, `tests/runtime/campaign-runtime.test.ts`

**Interfaces:**
- Consumes: `isCharacterInScope` and `ScopeCoordinates` (Task 1); `loadPinnedSystemModule` and `DEFAULT_SYSTEMS_ROOT` (Task 2, tests only).
- Produces:
  - `export function openStorage(dataFile: string)`, returning `{ db, dataDir, transaction, repos, rules, eventLog, checkpoints }`. `dataDir = path.dirname(dataFile)`. `transaction: <T>(work: () => T) => T` runs `db.transaction(work)()`. `repos` holds `campaigns`, `characters`, `characterDerivedState`, `encounterEntities`, `ownedItems`, `preparedPowers`, `runtimeSubjectResources`, `runtimeSubjectEffects`, `progression`, `cadenceState`, `sessions`, `turns`, `explanations`, `narrativeRefs`, `pendingNarrativeInfluences`, `relationships`, `narrativeConsequences`, `narrativeThreads`, and `policyVersions`, each from its `create*Repository(db)`. `rules = createRulesService(db)`, `eventLog = createEventLog(db)`, `checkpoints = createCheckpointService(db)`. Also `export type Storage = ReturnType<typeof openStorage>`.
  - `export function createCharacterScope(input: ScopeCoordinates & { characters: Storage['repos']['characters'] })`, returning `{ includes, find, require, list, listSummaries, listPlayableSummaries }` as the spec defines them. `export type CharacterScope = ReturnType<typeof createCharacterScope>`.
  - `export type OwnedRuntimeCollectionsLookup`: the exact shape of `ownedRuntimeCollectionsLookup` in `src/engine/persistent-tool-registry.ts:62-73`.
  - `export type CampaignRuntimeInput = { campaign: { id: string; systemModuleId: string; systemModuleVersion: string }; system: LoadedSystemModule; advancementDerivedStateLookup?: Record<string, unknown>; ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup; generateCharacterSuggestion?: (input: { seedPrompt: string }) => Promise<{ narrative?: Record<string, unknown>; stepPrompt?: string; suggestedStepId?: string }> }` (`LoadedSystemModule` is a type-only import from `src/modules/types.ts`).
  - `export function createCampaignRuntime(storage: Storage, input: CampaignRuntimeInput)`, returning `storage`, `campaign`, `system`, `advancementDerivedStateLookup`, `characterScope`, `rulesPack`, `advancementDerivedStateService`, `projectionService`, `resourceStateService`, `effectStateService`, `recoveryService`, `ownedRuntimeCollections`, `entityInstantiation`, `characterService`, `creationService`, `narrativeStateService`, `narrativeContextService`, `resolutionService`. `export type CampaignRuntime = ReturnType<typeof createCampaignRuntime>`.
  - `src/runtime/index.ts` re-exports these three files (and `session-runtime.ts` once Task 4 adds it).

- [ ] **Step 1: Write the failing storage test** `tests/runtime/storage.test.ts`, on a temp dir (`fs.mkdtemp` under `os.tmpdir()`, removed in `afterEach`, as `tests/engine/persistent-tool-registry.test.ts` does):
  - `it('opens a migrated database next to its data dir')`: `openStorage(path.join(dir, 'codex-dm.sqlite'))` has `dataDir === dir`, and `repos.campaigns.create({...})` followed by `repos.campaigns.get(id)` returns the row.
  - `it('rolls back a failed transaction')`: inside `transaction`, create a campaign, then throw. Afterwards `repos.campaigns.get(id)` is `null`.

- [ ] **Step 2: Write the failing scope test** `tests/runtime/character-scope.test.ts` on a temp storage. Seed with `repos.characters.upsert`, in this order: `pc-b` (player, in scope), `npc-a` (`kind: 'npc'`, in scope), `pc-old` (player, same campaign, `systemModuleVersion: '0.1.0'`), and `pc-other` (player, another campaign).
  - `list()` ids equal `['pc-b', 'npc-a']` filtered from `repos.characters.listByCampaign(campaignId)` order; assert against that call's order, not a literal.
  - `listSummaries()` ids are the scoped subset of `repos.characters.listSummaries(campaignId)`, in its order.
  - `listPlayableSummaries()` ids equal `['pc-b']`.
  - `find('pc-old')` is `null`. `find('pc-b')?.id` is `'pc-b'`.
  - `require('pc-old')` throws `'Character not found: pc-old'`.

- [ ] **Step 3: Write the failing campaign runtime test** `tests/runtime/campaign-runtime.test.ts`. On a temp storage, create a campaign pinned to `example-fantasy@0.2.0` and **no session**. Build with `system = loadPinnedSystemModule(DEFAULT_SYSTEMS_ROOT, 'example-fantasy', '0.2.0')`.
  - `it('builds without a session and writes nothing')`: after `createCampaignRuntime`, `SELECT COUNT(*) AS n FROM event_log` and `SELECT COUNT(*) AS n FROM rules_sections` both give `0`. `storage.rules.search('attack', { packId: runtime.rulesPack.id })` is empty.
  - `it('serves onboarding character import without a session')`: `runtime.characterService.importLibraryCharacter({ campaignId, templateId: 'apprentice-scout' })` returns a `characterId`, and `runtime.characterScope.listPlayableSummaries()` contains it.

- [ ] **Step 4: Run the three tests and confirm they fail**

Run: `./node_modules/.bin/vitest run tests/runtime`
Expected: FAIL, cannot resolve `src/runtime/*`.

- [ ] **Step 5: Implement `openStorage` in `src/runtime/storage.ts`.**

- [ ] **Step 6: Implement `createCharacterScope` in `src/runtime/character-scope.ts`** on `isCharacterInScope`. `listPlayableSummaries` filters on the record's `kind === 'player'`, as `src/app/campaign-services.ts:98-108` does.

- [ ] **Step 7: Implement `createCampaignRuntime` in `src/runtime/campaign-runtime.ts`.** Move the construction from `src/engine/persistent-tool-registry.ts:194-512` without changing behavior. Use `characterScope.require` in the owned-collection validators, `characterScope.find` in resolution's `getSubject`, and `storage.dataDir` for `characterService`. Add `creationService` and `narrativeContextService` as `bootstrap.ts:665-668` and `:730-735` build them, with `suggest` defaulting to `() => Promise.resolve({})`. Split the body into one private builder per domain: character state, owned collections and entities, characters, narrative, resolution. Do not call `assertAdvancementDerivedStateLookupConfigured`, `indexPack`, or anything that writes.

- [ ] **Step 8: Add `src/runtime/index.ts`** with re-exports only.

- [ ] **Step 9: Run the tests and confirm they pass**

Run: `./node_modules/.bin/vitest run tests/runtime && npm run check && npm run lint`
Expected: PASS, no type or lint errors.

- [ ] **Step 10: Commit**

```bash
git add src/runtime tests/runtime
git commit -m "refactor: add shared storage, character scope, and campaign runtime (SW-19)"
```

### Task 4: Session runtime and startup step

**Files:**
- Create: `src/runtime/session-runtime.ts`
- Modify: `src/runtime/index.ts`
- Test: `tests/runtime/session-runtime.test.ts`

**Interfaces:**
- Consumes: `Storage`, `CampaignRuntime`, `createCampaignRuntime` (Task 3).
- Produces:
  - `export type SessionRuntimeInput = { sessionId: string; getEventMetadata: () => ToolEventMetadata | undefined; turnContextAvailable: boolean }` (`ToolEventMetadata` from `src/tools/context.ts`).
  - `export function createSessionRuntime(campaignRuntime: CampaignRuntime, input: SessionRuntimeInput)`, returning `{ campaignRuntime, sessionId, cadenceService, saveCheckpoint, toolContext }`. `saveCheckpoint: (label: string) => Promise<string>`. `toolContext: ToolContext`. `export type SessionRuntime = ReturnType<typeof createSessionRuntime>`.
  - `export function runSessionStartup(runtime: SessionRuntime): void`.

- [ ] **Step 1: Write the failing test** `tests/runtime/session-runtime.test.ts`. Use a temp storage with a campaign pinned to `example-fantasy@0.2.0`, a session from `repos.sessions.ensure`, and a turn from `repos.turns.start`. Build the campaign runtime as in Task 3.
  - `it('saves a checkpoint for the session')`: `await saveCheckpoint('camp')` returns an id, and the latest event is `checkpoint_saved` with `payload.label === 'camp'`.
  - `it('refuses a checkpoint when the session row is missing')`: a session runtime for `'missing-session'` rejects with `'Missing session: missing-session'`.
  - Seeding for the next two cases: import `apprentice-scout` with `campaignRuntime.characterService.importLibraryCharacter`, then remove its resources with `repos.runtimeSubjectResources.deleteBySubject({ kind: 'character', id })`, so startup has something to reconcile. Upsert a copy of that record (from `repos.characters.get(id)`) with id `pc-old` and `systemModuleVersion: '0.1.0'`, also with no resources.
  - `it('indexes rules and reconciles only scoped characters at startup')`: after `runSessionStartup`, `storage.rules.search('attack', { packId })` is non-empty, and exactly one `character_state_reconciled` event exists, whose `payload.characterId` is the imported character. A second `runSessionStartup` adds no new `character_state_reconciled` event.
  - `it('stamps startup events with the metadata current at append time')`: build with `getEventMetadata: () => current`, where `let current: ToolEventMetadata | undefined = undefined`. Set `current = { turnId: turn.id, policyVersionId: 1 }` after construction and before `runSessionStartup`. The `character_state_reconciled` entry from `eventLog.listRecent(sessionId)` has `turnId === turn.id`.
  - `it('leaves pending narrative influences alone')`: enqueue one with `repos.pendingNarrativeInfluences.enqueue({ explanationRef: 'x', turnId: turn.id, policyVersionId: 1, stateIds: [], visibility: 'owner_audit', summary: 's' })`. After `runSessionStartup`, `listByTurn(turn.id)` still has length 1.

- [ ] **Step 2: Run it and confirm it fails**

Run: `./node_modules/.bin/vitest run tests/runtime/session-runtime.test.ts`
Expected: FAIL, cannot resolve `src/runtime/session-runtime.js`.

- [ ] **Step 3: Implement `createSessionRuntime`.** Move the cadence construction from `persistent-tool-registry.ts:437-485`, `saveCheckpoint` from `:514-542` (throwing `Missing session`; the campaign id comes from the scope, and characters are listed through `characterScope.listSummaries`), and the `ToolContext` literal from `:544-579`. `getEventMetadata` and `turnContextAvailable` come from the input. Pass `getEventMetadata` through as a function and never call it at construction.

- [ ] **Step 4: Implement `runSessionStartup`.** Index `rulesPack`, then run the loop from `persistent-tool-registry.ts:594-632` in one transaction over `characterScope.list()`. Move `reconciliationChanged` and the runtime-collections view (`:289-302`) into this file as private helpers. It never touches pending narrative influences.

- [ ] **Step 5: Re-export from `src/runtime/index.ts`.**

- [ ] **Step 6: Run the tests and confirm they pass**

Run: `./node_modules/.bin/vitest run tests/runtime && npm run check && npm run lint`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/runtime tests/runtime/session-runtime.test.ts
git commit -m "refactor: add session runtime and explicit startup step (SW-19)"
```

### Task 5: MCP tool registry uses the container

**Files:**
- Modify: `src/engine/persistent-tool-registry.ts`
- Test: `tests/engine/persistent-tool-registry-paths.test.ts` (new); existing `tests/engine/persistent-tool-registry.test.ts`, `tests/mcp/*.test.ts`

**Interfaces:**
- Consumes: `openStorage`, `createCampaignRuntime`, `createSessionRuntime`, `runSessionStartup`, `OwnedRuntimeCollectionsLookup` (Tasks 3-4); `assertContainedSegments`, `loadPinnedSystemModule` (Task 2).
- Produces: `createPersistentToolRegistry(options)` with an unchanged signature and messages. `PersistentToolRegistryOptions.ownedRuntimeCollectionsLookup` is typed `OwnedRuntimeCollectionsLookup`.

- [ ] **Step 1: Write the failing test** `tests/engine/persistent-tool-registry-paths.test.ts`:
  - `it('rejects an escaping system id before creating the database')`: with `dataFile = path.join(tempDir, 'nested', 'codex-dm.sqlite')`, `systemsRoot = DEFAULT_SYSTEMS_ROOT`, and `systemId: '..'`, the call throws `/escapes systems root/`, and `fs.existsSync(path.dirname(dataFile))` is `false`.

- [ ] **Step 2: Run it and confirm it fails**

Run: `./node_modules/.bin/vitest run tests/engine/persistent-tool-registry-paths.test.ts`
Expected: FAIL. Today `createDatabase` creates the directory before the path check.

- [ ] **Step 3: Rewrite `createPersistentToolRegistry`** in the spec's six steps. Run `assertContainedSegments(systemsRoot, systemId, systemVersion)` first. Delete `assertContainedSystemPath`, `toDirectoryUrl`, the local lookup type, and every import the file no longer uses. `readTurnContextMetadata` stays.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `./node_modules/.bin/vitest run tests/engine tests/mcp tests/tools`
Expected: PASS with no edits to existing files.

- [ ] **Step 5: Commit**

```bash
git add src/engine/persistent-tool-registry.ts tests/engine/persistent-tool-registry-paths.test.ts
git commit -m "refactor: build the MCP tool registry from the runtime container (SW-19)"
```

### Task 6: Live session, transcript session, and onboarding use the container

**Files:**
- Modify: `src/app/bootstrap.ts`, `src/app/campaign-services.ts`
- Test: existing `tests/app/live-session.test.ts`, `tests/app/shell.test.ts`, `tests/gm/codex-gm.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 2-4.
- Produces: `createLiveSession`, `createTranscriptSession`, and `runTranscript` unchanged in signature and behavior. `createCampaignServices(input)` returns the same `{ campaign, characterService, creationService, listPlayableCharacters }`, and `CampaignServices` stays exported.

- [ ] **Step 1: Rewrite the wiring in `createLiveSession`** following the spec's six steps:
  - `openStorage(dataFile)` replaces `bootstrap.ts:335-359`;
  - `createCampaignRuntime` replaces `:406-750` except `policyService`;
  - `createSessionRuntime` with `getEventMetadata: () => activeRuntimeTurnMetadata ?? undefined` and `turnContextAvailable: true` replaces `:751-811`;
  - drain, then `runSessionStartup`, replaces `:900-942`.
  
  Keep the `assertAdvancementDerivedStateLookupConfigured` call with consumer `'createLiveSession'`. `activeRuntimeTurnMetadata`, `activeCharacterDraft` (typed from `campaignRuntime.creationService.startDraft`), and `policyService` stay in bootstrap. Replace `getFirstRuntimeCharacterId`'s loop with `characterScope.list()[0]?.id ?? null`, and `isScopedCharacter` and `listScopedCharacterSummaries` with the scope. Use `toolContext` and `saveCheckpoint` from the session runtime everywhere the old locals were used. `loadCampaignRuntimeResources` loads the system with `loadPinnedSystemModule(DEFAULT_SYSTEMS_ROOT, ...)`. Delete bootstrap's `SYSTEMS_ROOT` and `reconciliationChanged`, the local lookup type (import `OwnedRuntimeCollectionsLookup`), and unused imports. `toDirectoryUrl` stays.

- [ ] **Step 2: Switch `createTranscriptSession`** to `openStorage(':memory:')` (using its `rules`, `eventLog`, and `checkpoints`) and `loadPinnedSystemModule(DEFAULT_SYSTEMS_ROOT, DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID, DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION)`. Nothing else changes.

- [ ] **Step 3: Rewrite `createCampaignServices`.** It calls `openStorage(path.join(input.dataDir, 'codex-dm.sqlite'))`, requires the campaign with the message `Missing campaign: <id>`, loads the system with `loadPinnedSystemModule(DEFAULT_SYSTEMS_ROOT, ...)`, calls `createCampaignRuntime`, and returns the four members (`listPlayableCharacters` is `characterScope.listPlayableSummaries`). Delete the file's own `SYSTEMS_ROOT` and every factory import.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `./node_modules/.bin/vitest run tests/app tests/gm tests/engine tests/mcp`
Expected: PASS with no edits to existing files.

- [ ] **Step 5: Commit**

```bash
git add src/app/bootstrap.ts src/app/campaign-services.ts
git commit -m "refactor: build live session and onboarding services from the runtime container (SW-19)"
```

### Task 7: Module examples use the container

**Files:**
- Modify: `src/modules/examples.ts:736-915`
- Test: existing `tests/modules/examples.test.ts`, `tests/modules/dnd5e-basic-module.test.ts`, `npm run module:check`

**Interfaces:**
- Consumes: `openStorage`, `createCampaignRuntime`, `createSessionRuntime` (Tasks 3-4).
- Produces: `createExampleRuntime(system, characters)` with an unchanged signature and `ExampleRuntime` shape.

- [ ] **Step 1: Rewrite `createExampleRuntime`** following the spec's five steps. The `try`/`catch` that closes the database on failure stays, around everything after `openStorage(':memory:')`. `getEventMetadata` returns `{ turnId: turn.id, policyVersionId: 1 }`. Reconcile seeded characters with `campaignRuntime.projectionService` exactly as `examples.ts:820-829` does, and do not call `runSessionStartup`. Return `db`, `characterSchemaValidator`, `characterRepo` (`storage.repos.characters`), and the five services under their existing `ExampleRuntime` names. Delete the factory imports the file no longer uses.

- [ ] **Step 2: Run the module checks and confirm they pass**

Run: `./node_modules/.bin/vitest run tests/modules && npm run module:check`
Expected: PASS with no edits to existing files. If any bundled example now fails because it depended on file order, stop and report it. Do not add an override.

- [ ] **Step 3: Commit**

```bash
git add src/modules/examples.ts
git commit -m "refactor: run module examples on the runtime container (SW-19)"
```

### Task 8: Docs, duplication check, and full verification

**Files:**
- Modify: `AGENTS.md` (Key Paths), `docs/architecture/overview.md` (Deterministic Engine list), `docs/codex-runtime-notes.md:94`, `src/tools/context.ts:95-98` (doc comment on `ToolContext`)

- [ ] **Step 1: Update the docs.**
  - `AGENTS.md`: add `src/runtime/` (storage, character scope, campaign and session runtime shared by the live session, the MCP server, onboarding, and module examples), and reword the registry line to say it opens the container for the MCP server process.
  - `overview.md`: add `src/runtime/` to the Deterministic Engine list.
  - `codex-runtime-notes.md` and the `ToolContext` comment: say that `createSessionRuntime` in `src/runtime/session-runtime.ts` builds the one `ToolContext`.

- [ ] **Step 2: Run the duplication check**

Run: `grep -nE "create[A-Za-z]+(Repository|Service|Projector|Resolver)\(" src/app/bootstrap.ts src/app/campaign-services.ts src/engine/persistent-tool-registry.ts src/modules/examples.ts`
Expected: exactly one match, `createPolicyService(` in `src/app/bootstrap.ts`.

Run: `grep -rn "character.systemModuleVersion" src`
Expected: matches only in `src/characters/scope.ts`.

- [ ] **Step 3: Run full verification**

Run: `npm run format:check && npm run lint && npm run check && npm test && npm run module:check`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add AGENTS.md docs/architecture/overview.md docs/codex-runtime-notes.md src/tools/context.ts
git commit -m "docs: describe the shared runtime container (SW-19)"
```
