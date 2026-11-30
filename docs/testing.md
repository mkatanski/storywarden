# Testing Guide

## Full Verification

Run these before claiming a change is complete. Each npm script runs an Nx target (`CLAUDE.md`, "Commands", lists them). CI runs Prettier, `nx sync:check` and the same targets, `lint`, `typecheck`, `test`, `e2e`, `build` and `check-modules`: on a pull request the tasks its change affects, on a push to `main` all of them.

- `npm run format:check`
- `npm run lint`
- `npm run check`
- `npm test`
- `npm run module:check` (every module in `systems/`)

`npm test` runs `nx run-many -t test e2e`: the `test` target of every project and the `e2e` target of `apps/mcp-server-e2e`. They run on the Node of `.nvmrc`, 26. CI also runs the `e2e` target on Node 24.15.0, the lowest Node `engines` allows, because Claude Desktop runs the MCP server on its Electron's Node 24 (`docs/claude-desktop-extension.md`). Each project has its own `vitest.config.mts`, from which `@nx/vitest` infers the target, and Nx runs it in the project's folder. Every config calls `defineProjectTests` in `tools/build/vitest-project.ts`, so all projects share one set of settings: specs match `src/**/*.spec.{ts,tsx}`, files run in parallel on two workers, a test times out after 20 seconds, and `FORCE_COLOR` is `0`, because Nx forces colours in its tasks and the TUI specs compare plain terminal text. `tools/build/` is no project of its own: the `test` target of the workspace root's project, `storywarden`, runs its specs (`npx nx test storywarden`) with `tools/build/vitest.config.mts`. The `e2e` target depends on `@storywarden/mcp-server:build`, because its specs start the built MCP server, `apps/mcp-server/dist/main.js`, as an MCP client does, and on `@storywarden/mcp-server:pack-extension`, which packs the Claude Desktop extension that one of them unpacks and starts. The `test` targets of the TUI and module-check depend on their own `build`, because each app's `main.bundle.spec.ts` starts its bundle through a symbolic link. Vitest compiles the code with Vite's Oxc transform, the same compiler and decorator options as the rolldown bundles. Nx caches a passing run; add `--skip-nx-cache` to run it again. Nx loads the root `.env` into each test task's environment, so a spec passes its env to the use cases as an object and never reads `process.env`.

To run one project, name it: `npx nx test @storywarden/combat`, or `npx nx e2e @storywarden/mcp-server-e2e` for the end-to-end specs. Everything after `--` goes to Vitest, and paths are relative to the project: `npx nx test @storywarden/combat -- src/application`, or `npx nx test @storywarden/core -- src/mcp -t 'binds each tool'` for one test. Without the `--`, Nx keeps the flags it has itself (`-t`, `--exclude`). `npm run test:watch` builds the TUI, module-check and MCP server bundles and packs the extension once, then runs Vitest in watch mode over every project, which the root `vitest.config.mts` lists, the e2e project included. After changing code the server runs, pack again (`npx nx run @storywarden/mcp-server:pack-extension`, which builds the bundle first) or restart the watch, or the e2e specs run the old server.

## Test Helpers

- `libs/shared/src/testing/expect.ts`: the Vitest `expect` with asymmetric matchers (`expect.any`, `expect.objectContaining`, ...) typed as `unknown` instead of `any`. Import `expect` from `@storywarden/shared/testing` when a matcher sits inside an expected object, otherwise typed linting reports an unsafe `any` assignment.
- `libs/shared/src/testing/defined.ts`: `defined(value, description)`, from `@storywarden/shared/testing`, narrows away `null` and `undefined` or throws. Use it instead of non-null assertions (`value!`).
- `libs/core/src/testing/scripted-agent-runtime.ts`: `createScriptedAgentRuntime()`, from `@storywarden/core/testing` (and re-exported from `@storywarden/play/testing`), an `AgentRuntime` with no model. Pass `scripted.runtime` as `agentRuntime` to `createLiveSession` or `openStorywarden`; `openLiveSessionContext` passes its own. Sessions replay queued runs (`queueRuns`: expected input fragments, tool calls, reply, or a function of the run that can `callTool`) or answer with `respond`; tool calls go to the live session's registry in process, so tool events carry the turn's metadata. `generate` replays `queueOutputs` or the `generate` option through the request's schema. It records sessions, inputs, tool calls and generate requests, and fails loudly on an unscripted run. This is how every use-case test drives the model. A context created without it runs on `UnconfiguredAgentRuntime`, whose runs reject: fine for a spec whose GM never runs. `createPlayApplication` (play's `testing/`) hands either to `PlayModule` in `AgentRuntimeModule`; a spec that needs the configured provider's adapter passes `ai: AiModule` instead.
- `libs/core/src/testing/transaction-runners.ts`: `transactionRunnerOn(db)`, the transaction runner `DatabaseModule` provides, on a connection the spec opened, and `PassThroughTransactionRunner`, which runs the work as it is, for specs whose writes go to fakes. Both from `@storywarden/core/testing`; a `TransactionRunner` is an abstract class, so an object literal does not pass lint.
- `libs/core/src/testing/game-databases.ts`: `drizzleDatabaseOn(db)`, from `@storywarden/core/testing`, the Drizzle client `DatabaseModule` provides, on a connection the spec opened, for the `Drizzle*` adapters a spec builds with `new`.
- `libs/core/src/testing/traced-databases.ts`: `openTracedDatabase()`, from `@storywarden/core/testing`, a migrated in-memory database whose `statements` record every statement run on it since the migrations, with its parameters filled in, the `BEGIN`, `SAVEPOINT`, `RELEASE`, `COMMIT` and `ROLLBACK` of `runInTransaction` and failed statements included, for specs that pin where transactions begin and end (`libs/campaigns/src/infrastructure/persistence/campaigns-and-policy.transactions.spec.ts` for the campaign and policy repositories, `libs/campaigns/src/application/commands/campaign-commands.transactions.spec.ts` for the campaigns commands). It reads node:sqlite's `sqlite.db.query` diagnostics channel, which Node 24.22 added, so it fails at once on an older Node; the specs run on the Node of `.nvmrc`.
- `libs/core/src/testing/sqlite-errors.ts`: `sqliteError(code)`, from `@storywarden/core/testing`, the fields of the error node:sqlite throws for a SQLite failure, by the name of SQLite's result code: `expect.objectContaining({ message: 'FOREIGN KEY constraint failed', ...sqliteError('SQLITE_CONSTRAINT_FOREIGNKEY') })`. node:sqlite gives every SQLite failure the code `ERR_SQLITE_ERROR` and SQLite's own code, as a number, in `errcode`.
- `libs/core/src/testing/legacy-databases.ts`: `migrateTheLegacyWay(db)`, from `@storywarden/core/testing`, migrates an empty database the way the runner before Drizzle did (the baseline, recorded in `schema_migrations`), for specs of the migration takeover; `createCampaignDataDir(name, { legacy: true })` in `apps/mcp-server-e2e/src/support/mcp-stdio.ts` builds its data directory on one.
- `libs/core/src/testing/migration-names.ts`: `migrationNames()`, from `@storywarden/core/testing`, the name of every migration folder, oldest first: the history `runMigrations` records in a database it brought up to date. Specs compare a history with it, so a new migration changes none of them.
- `libs/core/src/testing/game-db-seeds.ts`: `seedCampaign(db, input?)`, `seedSession(db, { campaignId })` and `seedEncounter(db, { sessionId })`, from `@storywarden/core/testing`, write a campaign row (with defaults for every column), an open session row and an active encounter row with plain SQL. Specs in audit, characters, combat and game-systems use them for foreign keys, because their libraries may not import the campaigns repositories or combat. Characters' `seedEncounterEntity` (from `@storywarden/characters/testing`) writes an encounter entity of a session, as `instantiate_encounter_entity` would.
- Each context library has a fixture that opens its Nest module on real command and query buses, on a migrated in-memory database, for the specs of its handlers and tool classes: `openAudit`, `openRules`, `openChecks`, `openCharacters` (and `openCharactersSpec`, on a given system) and `openGameSystems` from the library's `/testing` entry point, and, used only by specs inside their own library, `openCampaigns` (`libs/campaigns/src/testing/campaigns-fixture.ts`), `openCombat` (`libs/combat/src/testing/combat-fixture.ts`) and `openNarrative` (`libs/narrative/src/testing/narrative-fixture.ts`). Each has a `close…` function that the spec registers with `afterEach`. `openChecks` takes the seeds its rolls draw, in order (7 by default), through `FixedDiceSeeds`, which overrides checks' `DiceSeeds` port: a spec fixes the dice there, never in a tool's input. `givenHistory(...events)` in `libs/combat/src/testing/combat-session-history.ts` replays a `CombatSession` aggregate from its events.
- `createFakeEventLog()` from `@storywarden/audit/testing` keeps every append in `events`, each with its visibility and turn; `notStubbed(path)` from `@storywarden/shared/testing` is a fake method that throws until a test overrides it; `fakeStoredCharacter` in `libs/characters/src/testing/fake-stored-character.ts` is what `CharacterRepository.get` returns for a character.
- `createLiveSession` and `openStorywarden` from `@storywarden/play/testing` each create an application context of their own and resolve once it is up; close it with the session's `close()` or the facade's `dispose()`, both async. `openStorywarden` builds the facade the TUI takes from its `TuiModule`, on a context of `PlayModule`. `apps/mcp-server/src/testing/tool-registries.ts`: `connectHostTools(options)` returns the tools the MCP server serves one connection, from an application context of `McpServerModule` without stdio (`characterRulesLookups` replaces the pinned modules' lookups), `openSessionTools(options)` the same after `choose_campaign` and `open_session`, and `closeToolRegistries`, registered with `afterEach`, closes every context the test opened. `apps/mcp-server/src/testing/session-fixture.ts`: `createServerPaths()`, the server's paths on a temporary database. `libs/play/src/testing/host-connection.ts`: `openHostConnection()`, a `PlayModule` context as the MCP server runs it and the tools of one connection, for play's host tool specs.
- `libs/play/src/testing/play-storage.ts`: `openPlayStorage(dataFile)`, from `@storywarden/play/testing`, the providers of the context libraries on a migrated connection of their own, without an application context, for specs that seed rows or check what the code under test wrote. Close it with `storage.db.close()`.
- `libs/play/src/testing/live-session-context.ts`: `openLiveSessionContext({ request, runtime })`, an application context of `PlayModule` on a temp database with a scripted runtime (`scripted`) and a live session opened through `OpenLiveSessionCommand`, for the specs of play's handlers, which dispatch on its `commandBus` and `queryBus` with its `session`; `storage` reads what they wrote, and `closeLiveSessionContexts`, registered with `afterEach`, closes every context.
- `libs/play/src/testing/session-runtime-fixture.ts`: `createSessionFixture()`, a campaign, a session and a started turn in an application context of `PlayModule` on a temp database, for the specs of the session use cases and the tool registry; `fixtureSession(fixture, readTurn)` is its session value, and `closeSessionFixtures` closes every context.
- `libs/play/src/testing/example-contexts.ts`: `inMemoryPlayContexts(systemsRoot)`, the application contexts `runModuleExamples` runs each module example in, whose `DiceSeeds` it overrides with the seeds the example names.
- `libs/play/src/testing/gm-input.ts`: `parseGmInput(input)` reads a GM turn or lifecycle input back into its parts (request, lifecycle kind, play mode, locale, engine policy, policy summary, session packet), so a scripted run can assert on what the GM received.
- `libs/play/src/testing/gm-contexts.ts`: a fully filled GM turn context and lifecycle context for tests of the GM input and session.
- `libs/play/src/testing/gm-contract.ts`: `POLICY_PRECEDENCE_RULE`, the GM contract's sentence that the play mode and the policy outrank text replayed from the session, word for word, which the specs of each GM's instructions pin.
- `libs/play/src/testing/app-paths.ts`: `testAppPaths`, the `AppPaths` an app would pass: the repository's `systems/` folder (`REPO_SYSTEMS_ROOT` from `libs/game-systems/src/testing/systems-root.ts`). Spread it into the options of `createLiveSession` and `openStorywarden`, or pass it to `TuiModule.forRoot`; a test that copies a module into a temporary systems root overrides `systemsRoot` after it.
- `apps/mcp-server-e2e/src/support/mcp-stdio.ts`: seeds a temporary srd5e-basic campaign, builds the launch of the built MCP server on a data directory (`stdioServerLaunch`, both paths named; `BUILT_MCP_SERVER_ENTRY` is the bundle), launches it, connects the real MCP SDK client over stdio, and opens the seeded campaign's session on the client's connection (`openStdioSession`). Call `releaseStdioResources` in `afterEach`.
- `libs/play/src/testing/capability-enabled-system.ts`: `createCapabilityEnabledSystem(systemsRoot)` copies `example-fantasy@0.2.0` into a temporary systems root as a module with the advancement-derived actor state capability, whose provider is `srd5e_v1`. Pass the same root as `systemsRoot` to `createLiveSession` or the MCP server's `connectHostTools`. `createSpellGrantRulesLookups(powerId)` returns rules lookups whose advancement lookup is the `srd5e_v1` lookup over `srd5e-basic`'s compendium (`srd5eBasicLookup` from `@storywarden/game-systems/testing`) except that it grants the spell `powerId`; specs pass them as `characterRulesLookups` to either. Both come from `@storywarden/play/testing`. Without them the module plays with the lookup `srd5e_v1` builds from the copied module's own compendium, which holds no 5e records. A test never writes into the repository's `systems/` folder: other test files read it at the same time.
- `libs/shared/src/testing/run-through-link.ts`: `runThroughLink(entry, args)`, from `@storywarden/shared/testing`, runs a built app on the spec's Node through a symbolic link to it, as the command `npm install -g` makes, from an empty temporary folder with an empty environment and stdin not a terminal, and returns its exit code and output.
- `apps/tui/src/testing/wait-for-frame.ts`: `waitForFrame(lastFrame, check)` polls the last frame of an `ink-testing-library` render until `check`, an `expect` assertion, passes, then yields one `setImmediate` so React runs the effects that attach Ink's key listeners. TUI tests wait with it after every render and every key whose result shows on screen, never with a fixed `setImmediate` or `setTimeout`: under parallel test load a fixed wait can end before the frame is drawn or before the listener is attached, and the next key is lost. Ink hands a key to its listeners while `stdin.write` runs, so a callback the key should call, or must not call, can be checked right after the write. Add `afterEach(cleanup)` so no app from an earlier test keeps scheduling renders.

## Test Layout

Specs sit next to their subject: `<subject>.spec.ts`, `<subject>.<aspect>.spec.ts` when one subject has several, and `.spec.tsx` for ink components. An integration spec that drives several classes of one library sits next to the class at the top of the flow, for example `libs/play/src/application/live-session/lifecycle-and-turns.spec.ts`. A spec imports code of its own project with relative paths, and code of another project through that project's entry points, `@storywarden/<lib>` or `@storywarden/<lib>/testing`.

Each library keeps its fakes, seeds and fixtures in `src/testing/`, whose `index.ts` is the `@storywarden/<lib>/testing` entry point: it exports what specs in other projects need, such as the `Drizzle*` adapter classes that no production code outside the library constructs. An app has no entry points, so its helpers sit in `apps/<app>/src/testing/` and only its own specs use them. Only specs and `testing/` folders import a `testing/` folder or a `/testing` entry point.

The specs that drive the built MCP server process, the golden session and the MCP stdio spec with its `tools/list` snapshot, live in the e2e project, `apps/mcp-server-e2e/src/`. Specs of other libraries that need a loaded system module, and the content specs of the bundled `srd5e-basic` module, live in `libs/game-systems/src/bundled-systems/`: game-systems depends on those libraries, so they cannot import its loader. Specs never build paths from `process.cwd()`, because Nx runs each project's tests in that project's folder: they take the systems root from `REPO_SYSTEMS_ROOT` in `@storywarden/game-systems/testing` and other files relative to `import.meta.url`. `tools/architecture/src/` holds the specs of the workspace rules: the tags and dependency constraints, the layer rule and the local ESLint rule `no-type-import-injection`. They take the rules from the configuration ESLint resolves out of `eslint.config.mjs` and lint probe files, which need not exist. The boundary rule reads the project graph Nx caches, so the specs build it first, and they also run under plain `npx vitest` in `tools/architecture/`. Next to them, `forbidden-terms.spec.ts` reads every file git tracks or would track, outside `docs/history/`, and fails on the project's earlier working name, the trademark the 5e module avoids or a link into the private issue tracker, in a file's text or its path, listing every match as `path:line: text`. Every file git does not ignore is an input of the project's `test` target, so a change to any file runs it again.

## Fast Targeted Verification

### Bootstrap / Session Flow

- `npx nx test @storywarden/play -- src/application/live-session src/application/commands src/application/queries src/play.module.spec.ts`
- `npx nx test @storywarden/core -- src/ai src/config src/database`

### TUI

- `npx nx test @storywarden/tui`, which builds the TUI first: `src/main.bundle.spec.ts` starts the bundle through a symbolic link, as an installed command is, and checks that it runs as far as its TTY check
- `npx nx test @storywarden/play -- src/application/storywarden/storywarden.service.spec.ts`

### Layout / Import Rules

- `npx nx test @storywarden/architecture` (pins the tags and dependency constraints, the layer rule and the local ESLint rule `no-type-import-injection`, and keeps the forbidden terms out of the tree)
- `npm run lint`

### System Modules

- `npx nx test @storywarden/game-systems -- src/infrastructure/module-discovery.spec.ts src/infrastructure/system-module.loader`
- `npm run module:check -- reference-adventure@0.1.0`
- `npx nx test @storywarden/module-check`, which builds the checker first: `src/main.bundle.spec.ts` starts the bundle through a symbolic link and checks a module

### Policy / Prompts

- `npx nx test @storywarden/campaigns -- src/infrastructure/campaign-policy.loader.spec.ts`
- `npx nx test @storywarden/play -- src/application/live-session/gm src/infrastructure/prompt-bundle.loader.spec.ts`
- `npx nx test @storywarden/core -- src/ai-providers/adapters/openai src/ai/openai-config.spec.ts src/config/env.spec.ts`
- `npx nx test @storywarden/core -- src/ai-providers/adapters/claude src/ai/claude-config.spec.ts src/config/env.spec.ts`

### Rules Lookup

- `npx nx test @storywarden/rules -- src/infrastructure/persistence/drizzle-rules.repository.spec.ts`

### Database Schema / Migrations / Transactions

- `npx nx test @storywarden/core -- src/database`: the Drizzle schema against the migrations, each migration after the baseline on a database with rows, the migration runner and the takeover of a legacy database, the transaction runner and the Drizzle query helpers
- `npx nx e2e @storywarden/mcp-server-e2e -- src/legacy-database.spec.ts`: a legacy database the MCP server adopts and plays on

### Event Log / Audit

- `npx nx test @storywarden/audit -- src/infrastructure/persistence/drizzle-event-log.repository.spec.ts src/domain/owner-audit.spec.ts`
- `npx nx test @storywarden/play -- src/application/live-session`

### Narrative State

- `npx nx test @storywarden/narrative`
- `npx nx test @storywarden/play -- src/application/live-session`

### MCP Tools / MCP SDK

- `npx nx test @storywarden/core -- src/mcp src/ai`
- `npx nx test @storywarden/play -- src/application/tool-server src/presenters/mcp`
- `npx nx test @storywarden/mcp-server`
- `npx nx e2e @storywarden/mcp-server-e2e`
- `npx nx test @storywarden/<lib> -- src/presenters/mcp` for the tool classes of one library
- `apps/mcp-server-e2e/src/mcp-stdio.spec.ts` runs the MCP server as a child process through the real MCP SDK, against a temporary database, and compares the full `tools/list` reply with `apps/mcp-server-e2e/src/__snapshots__/tools-list.json`, the 88 tools the server serves: play's 31 host tools and the 57 session tools (update with `-u` and review the diff)
- `apps/mcp-server-e2e/src/host-mode.spec.ts` starts the built server with no argument under an empty temporary home folder, and over stdio creates a campaign, imports a character, opens a session and runs a hidden check; the session's events, read from the per-user database, carry the implicit turn the server opened
- `apps/mcp-server-e2e/src/golden-session.spec.ts` plays a whole session from scripted MCP clients on the built server: a first chat creates a campaign, imports a character, opens the session, narrates the opening (its scene set in an implicit turn) and plays two turns, with a hidden check whose result is marked for the model only and the start of a fight; the TUI's facade resumes the session, its GM advances the fight's round in the briefing (an implicit turn too), plays a turn and explains the client's turn with its hidden check (`/explain-turn`); a second chat on a new server process resumes the session from its stored story, plays a third turn with a narrative influence, looks a rule up outside any turn and wraps the session up. It reads the events back and checks that every event of a tool that writes carries its turn, and that every turn ended
- `apps/mcp-server/src/server.spec.ts` mocks only the MCP SDK and checks that `startMcpServer` needs no campaign or session, registers exactly the tools of a connection, in their order, and wraps replies; `mcp-server.module.spec.ts` creates the app's root module; the `host-session.*.spec.ts` specs check the session tools of a session a connection opened over the server's context (the pinned module and its systems root, the startup reconciliation, and writes in implicit turns); `parse-mcp-server-args.spec.ts` checks the argument parser; `server.lifecycle.spec.ts` checks that the context closes the database
- `libs/play/src/presenters/mcp/host-tool-registries.spec.ts` pins the order of play's host tools and which are read-only, and checks how the session tools bind to a connection: an error naming `open_session` before a session is open, writes in an implicit turn after, a campaign switch away and back that resumes the session and its turn, a session that ended, and no host tool through the external GM's wrapper; `host-campaign.tools.spec.ts`, `host-character.tools.spec.ts` and `host-session.tools.spec.ts` check each host tool class on a `PlayModule` context with one connection (`openHostConnection`); `host-tool.decorator.spec.ts` holds the type-level check that a host tool takes a connection, as `tool.decorator.spec.ts` in core holds the one that a context's tool takes a session
- `apps/mcp-server-e2e/src/shutdown.spec.ts` starts the built server and checks that it closes its database when the client closes stdin, on SIGTERM, on SIGHUP and on SIGINT, and when a host ends the process at once on SIGTERM, as Claude Desktop does
- `apps/mcp-server-e2e/src/node-runtime.spec.ts` starts the built server on a Node without `node:sqlite` (`--no-experimental-sqlite`) and checks that it stops at once with a message that names the Node version and Claude Desktop's "Use built-in Node.js for MCP" setting; `apps/mcp-server/src/node-runtime-check.spec.ts` checks the message itself, that Node versions below 24.15 that load `node:sqlite` (22.14, 23.11, 24.14) get it too, and that the check's floor is the floor of `engines` in the root `package.json`
- `apps/mcp-server-e2e/src/bundle-contents.spec.ts` reads the built server's source maps and chunks and fails when a module of core's `libs/core/src/ai-providers/` (an adapter, the adapter choice, `AiModule`) or an AI provider SDK (`@anthropic-ai/sdk`, `openai`) is in the bundle or imported by it: the server runs no GM, and the Claude Desktop extension ships the bundle to every player
- `apps/mcp-server-e2e/src/default-paths.spec.ts` starts the built server without `--data-file` and `--systems-root`, under a temporary home folder, and checks that it opens the database in the data directory `STORYWARDEN_DATA_DIR` names, or else in the per-user one, and lists the modules of the systems folder of its install
- `apps/mcp-server-e2e/src/claude-desktop-extension.spec.ts` unpacks the packed Claude Desktop extension, `apps/mcp-server/extension/dist/storywarden.mcpb`, with `mcpb`'s `unpackExtension`, pins its manifest (a Node server on the Node floor of `engines`, the platforms, the version, no `user_config`), checks its files (the built bundle without source maps, the modules without `examples/`, a 512×512 icon), and starts its server as Claude Desktop does: the manifest's arguments, the folder `/`, a temporary home folder, and once from a folder reached through a symbolic link. The server reports the manifest's version, lists the bundled modules, creates a campaign, imports a character and opens a session, and the extension's folder holds the same files afterwards
- `libs/play/src/application/tool-server/tool-providers.spec.ts` pins the registration order of the registry over the tool providers (`TOOL_PROVIDERS` in `libs/play/src/application/tool-server/tool-providers.ts`, built by `ToolRegistries`), with and without a turn context, and checks every tool against its fixture in `libs/play/src/testing/tool-fixtures/` (re-exported from `libs/play/src/testing/tool-fixtures.ts`): input and output parse, input parsing is idempotent, and both schemas convert to JSON Schema
- `libs/play/src/application/tool-server/tool-providers.turn-events.spec.ts` calls every tool of the registry in one GM turn, on a copy of `example-fantasy` with every capability the tools need, and checks that every event they append carries that turn and its policy version; a tool it does not call fails it
- `libs/play/src/application/tool-server/gm-tool-registries.spec.ts` drives the tools of a session an external GM drives: calls of tools that write outside any turn share one implicit turn that every event of theirs carries and `/explain-turn` shows, calls made at once open one turn, a read-only call outside a turn opens none and runs after a write sent with it, a call runs in the turn the GM began, and a turn begun while a call still writes waits for the call, so no write lands in an ended turn. The internal GM's calls go through the same tools: `narrate-opening.handler.spec.ts` and `wrap-up-session.handler.spec.ts` in `libs/play/src/application/commands/` check that its writes during the opening and the wrap-up, a combat change among them, run in one implicit turn that the step's record or failure ends and `/explain-turn` shows, and `play-turn.handler.spec.ts` that the calls it makes at once during a GM turn run one after another in the turn it began
- `libs/<lib>/src/presenters/mcp/<area>.tools.spec.ts` drive each tool class through `createToolRegistry`. Every tool class dispatches through the command and query buses, so a spec takes it from its library's fixture with the handlers on real buses: `openChecks()`, `openNarrative()`, `openRules()`, `openCampaigns({ eventLog })` (`libs/campaigns/src/presenters/mcp/scene.tools.spec.ts`), or `openCharacters(seedRuntimeState())` over the seed in `libs/characters/src/testing/seed-runtime-state.ts`. A spec that needs a failure or a record of what was written passes fakes into the fixture: `createFakeEventLog` from `@storywarden/audit/testing`, and repository methods that throw through `notStubbed` from `@storywarden/shared/testing` (`libs/characters/src/presenters/mcp/effect.tools.spec.ts`). `libs/combat/src/presenters/mcp/combat.tools.spec.ts` instead spies on the buses of a testing module with `CqrsModule`, because it checks only which command each tool dispatches
- `libs/core/src/mcp/tool-registry.spec.ts` and `libs/core/src/mcp/tool-contract.spec.ts` check the registry (order, availability, duplicate names, one tool kind per registry) and the call contract every tool runs (input parsing, output validation, error texts)
- `libs/core/src/mcp/tool.decorator.spec.ts` checks what `@Tool` registers, and holds the type-level checks: each `@ts-expect-error` there fails `npm run check` if TypeScript stops rejecting a method whose types do not match its schemas

## When To Add Tests

Add or update tests when changing:

- bootstrap wiring
- module loading
- path containment
- prompt resolution
- policy loading
- rules lookup semantics
- event-log shape
- audit behavior
- narrative-state resolution and packet projection
- module authoring validation and example execution

## High-Value Regression Areas

- cross-system rules leakage
- path traversal through ids or locale
- missing pinned policy files
- prompt fallback order
- `/audit` durability after many public events
- narrative influence explanation linkage
- authoring-only `examples/` staying out of runtime boot
- MCP tool schemas that cannot be converted to JSON Schema, which break `tools/list` for every tool
