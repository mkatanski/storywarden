# Testing

Where specs go, which helper opens what, how to fake a dependency, and which specs guard behaviour
that must not change. Read it before you write, move or rename a spec, add a test helper, or change
anything a regression guard pins. `docs/architecture/design.md` section 9 has the reasoning; the
`nestjs` skill's `references/testing.md` has `Test.createTestingModule` itself.

## Contents

- Running specs
- Rules for every spec
- Where a spec goes
- Test support: `testing/` folders and entry points
- A context's handlers on real buses
- Play's application contexts
- Core and shared helpers
- Fakes
- Tool specs
- Module specs
- End-to-end specs
- Regression guards
- Architecture specs

## Running specs

- `npm test` runs `nx run-many -t test e2e`: every project's `test` target and the `e2e` target of
  `apps/mcp-server-e2e`.
- One project: `npx nx test @storywarden/combat`; the end-to-end specs:
  `npx nx e2e @storywarden/mcp-server-e2e`. Everything after `--` goes to Vitest, with paths
  relative to the project: `npx nx test @storywarden/core -- src/mcp -t 'binds each tool'`.
- Nx caches a passing run; add `--skip-nx-cache` to run it again, and `--output-style=stream` to see
  the output inline.
- Every project's `vitest.config.mts` calls `defineProjectTests` (`tools/build/vitest-project.ts`):
  specs match `src/**/*.spec.{ts,tsx}`, files run in parallel on two forked workers, a test times
  out after 20 seconds, and `FORCE_COLOR` is `0`, because Nx forces colours and the TUI specs
  compare plain text. The specs of `tools/build/`, which is no project, sit next to their subject
  there; the root project's `test` target runs them (`npx nx test storywarden`).
- The `e2e` target builds the MCP server and packs its Claude Desktop extension first
  (`@storywarden/mcp-server:build` and `:pack-extension`): its specs start
  `apps/mcp-server/dist/main.js` as an MCP client does, and one unpacks and starts
  `apps/mcp-server/extension/dist/storywarden.mcpb`.
- The `test` targets of `tui` and `module-check` build their own app first: each app's
  `main.bundle.spec.ts` starts `apps/<app>/dist/main.js` through a symbolic link
  (`runThroughLink`). `npm run test:watch` builds the three apps and packs the extension once;
  pack again (`npx nx run @storywarden/mcp-server:pack-extension`) after changing code the server
  runs.

## Rules for every spec

- Never read `process.env`. Nx loads the root `.env` into every task, and a developer's `.env` must
  not change a spec; pass the env to the code under test as an object.
- Never build a path from `process.cwd()`: Nx runs each project's tests in that project's folder.
  Take the systems root from `REPO_SYSTEMS_ROOT` (`@storywarden/game-systems/testing`) and other
  files relative to `import.meta.url`.
- Never write into the repository's `systems/` folder: other spec files read it at the same time.
  Copy a module into a temporary root instead (`createCapabilityEnabledSystem`).
- Close what you open. Every `open*` helper has a `close*` (or the handle's `close()`/`dispose()`);
  register it with `afterEach`.
- A spec may import only projects its own project may depend on (the tags in `eslint.config.mjs`
  count for specs too), through their entry points: `@storywarden/<lib>` or
  `@storywarden/<lib>/testing`. Inside its own project it imports relatively.

## Where a spec goes

- Next to its subject: `<subject>.spec.ts`, `<subject>.<aspect>.spec.ts` when one subject has
  several (`combat-session.encounters.spec.ts`), `.spec.tsx` for ink components.
- An integration spec that drives several classes of one library sits next to the class at the top
  of the flow (`libs/play/src/application/live-session/lifecycle-and-turns.spec.ts`). A few
  persistence specs cover several repositories of one library and are named for what they pin
  (`campaigns-and-policy.spec.ts`, `campaigns-and-policy.transactions.spec.ts`,
  `migrations-and-schema.spec.ts`, `turns-and-events.spec.ts`), and so does campaigns'
  `campaign-commands.transactions.spec.ts`, which pins the transaction of every campaigns command.
- A spec of another library's class that needs a loaded system module lives in
  `libs/game-systems/src/bundled-systems/` (`characters/`, and `srd5e-basic/` for that module's
  content, runtime mechanics and the `srd5e_v1` provider's derived state on its compendium):
  game-systems depends on those libraries, so they cannot load a module themselves. Play's specs
  load modules in place. The plugin's own specs compile on a small compendium of their own
  (`libs/plugins/srd5e-v1/src/testing/compendium.ts`).
- Specs that drive the built MCP server process live in `apps/mcp-server-e2e/src/`. A spec that
  starts the built TUI or module-check sits next to the app's entry, as `main.bundle.spec.ts`.
- Rule specs of the workspace live in `tools/architecture/src/`, and so does the guard that keeps
  forbidden terms out of the tree.

## Test support: `testing/` folders and entry points

- Each library keeps its fakes, seeds and fixtures in `src/testing/`. Its `index.ts` is the
  `@storywarden/<lib>/testing` entry point and exports what specs in other projects need: the
  `Drizzle*` adapter classes no production code outside the library may construct, static port
  adapters, fixtures. Helpers only the library's own specs use stay unexported (`openCampaigns`,
  `openCombat`, `openNarrative`, `givenHistory`, `seedRuntimeState`).
- An app has no entry points: its helpers sit in `apps/<app>/src/testing/` and only its own specs
  use them.
- Only specs and `testing/` folders import a `testing/` folder or a `/testing` entry point; lint
  enforces it.
- File fixtures (YAML, Markdown, JSON) sit in `src/testing/fixtures/` of the library that owns the
  concept (campaign policy files in `libs/campaigns/src/testing/fixtures/`).

## A context's handlers on real buses

Each context's fixture builds a testing module with `CqrsModule.forRoot()`, the context's handlers
and adapters for its ports, calls `init()` (the buses register handlers at bootstrap), and collects
the published events from `EventBus`:

| Helper (file)                                                         | Opens                                                                                                                       |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `openChecks(profiles, findSubject, diceSeeds?)` (`checks-fixture.ts`) | the check and dice handlers, a `FakeEventLog`, subjects a spec hands in, rolls that draw `diceSeeds` (`FixedDiceSeeds`)     |
| `openCombat({ definitions? })` (`combat-fixture.ts`)                  | `CombatModule` on an in-memory database with a session and a turn; characters' expiry and recovery spied on                 |
| `openCharacters(inputs)`, `openCharactersSpec(system)`                | the characters handlers and every characters tool over given providers, or over a fresh database with `pc_1` in scope       |
| `seedRuntimeState(options?)` (`seed-runtime-state.ts`)                | every characters provider over an in-memory database with two campaigns, resources and effects; feed it to `openCharacters` |
| `openCampaigns(options?)` (`campaigns-fixture.ts`)                    | the campaigns handlers and the scene tools on a database in a data directory of its own, or on a connection a spec hands in |
| `openNarrative(definitions?)` (`narrative-fixture.ts`)                | the narrative handlers and tools over an in-memory database with one session and a started turn                             |
| `openRules(...systems)` (`rules-fixture.ts`)                          | the rules handlers, a real repository, a `FakeEventLog`                                                                     |
| `openAudit()` (`audit-fixture.ts`)                                    | the audit handlers on a database with two campaigns and a session each                                                      |
| `openGameSystems(systemsRoot?)` (`game-systems-fixture.ts`)           | `GameSystemsModule` on the repository's `systems/` or another root                                                          |
| `openCharactersModule(input)` (game-systems' `testing/`)              | `CharactersModule` over one loaded system module, for `bundled-systems/characters/`                                         |

Each returns `moduleRef` and the buses, the ones whose handlers publish also `published`, and has
a matching `close*` function (`closeCharactersModules` for the last).

Static port adapters for a spec's own module: `Static*SystemSource` (characters, combat, checks,
narrative, rules), `StaticAdvancementProviders`, `StaticCharacterRulesLookups`,
`charactersSystem()`, `createCombatDefinitions()`, `combatPin`, `checksPin`, and the context values
`charactersCampaign`, `charactersSession`, `checksCampaign`, `checksSession`. `*PortsModule.forSpec`
(characters, checks, combat, narrative, rules) binds those ports for a spec that compiles the real
module.

Dice: no tool input takes a seed, so a spec never fixes a roll through a tool's input. It fixes
the seeds where the engine draws them, checks' port `DiceSeeds`: `openChecks`'s `diceSeeds` (7 by
default, a natural 6 on a d20), or `overrideProvider(DiceSeeds).useValue(new FixedDiceSeeds([...]))`
on a testing module, as `inMemoryPlayContexts` does. Any other context, the apps and the built MCP
server draw random seeds, so their specs and the e2e specs assert only what holds for any roll.
A stored roll (`resolution_resolved`, `dice_rolled`) is what the tool returned plus each roll's
`rollAlgorithm`, which the tools leave out: a spec that compares the two turns the tool's result
into the stored payload with `storedResolution` or `storedDiceRoll` (`@storywarden/checks/testing`).

## Play's application contexts

From `libs/play/src/testing/` (the exported ones through `@storywarden/play/testing`):

- `createPlayApplication(...)`: an application context of `PlayModule`; the others build on it.
- `createLiveSession(options)`: a live session in a context of its own; `close()` closes both.
- `openStorywarden(options)`: the facade the TUI takes from `TuiModule`, on a context of its own;
  `dispose()` closes it, twice is safe.
- `openLiveSessionContext({ request, runtime, dataDir })`: a context with a scripted runtime and a
  live session opened through `OpenLiveSessionCommand`, for the specs of play's handlers, which
  dispatch on its buses with its `session`; `storage` reads what they wrote.
  `request: { gm: 'external' }` opens a session an external GM drives. The internal GM's tool
  calls (`scripted.queueRuns`) and an external GM's may open implicit turns outside a begun turn.
  `dataDir` (an earlier context's `dataDir`) opens the session again in a new context on the same
  database, as a process started again does: what the earlier context left in progress is closed
  then (`close-abandoned-progress.handler.spec.ts`).
  `session-records.ts` reads its events (`sessionEvents`) and turns (`sessionTurns`) and queues a
  pending influence of a turn (`queueInfluence`).
- `createSessionFixture()`: a campaign, a session and a started turn, for the session use cases and
  the tool registry; `fixtureSession(fixture, readTurn)` is its session value.
- `openPlayStorage(dataFile)`: the context libraries' providers on a second connection, without an
  application context, to seed rows or check writes; close it with `storage.db.close()`.
- `inMemoryPlayContexts(systemsRoot)`: the contexts the module example harness runs examples in,
  each with `DiceSeeds` overridden by the seeds its example names.
- `testAppPaths`: the `AppPaths` an app passes (the repository's `systems/` and the built MCP
  server); spread it into the options of `createLiveSession` and `openStorywarden`.
- `createCapabilityEnabledSystem(systemsRoot)` and `createSpellGrantRulesLookups(powerId)`: a
  temporary module with the advancement capability, and rules lookups (passed as
  `characterRulesLookups`) whose `srd5e_v1` lookup reads `srd5e-basic`'s compendium
  (`srd5eBasicLookup` from `@storywarden/game-systems/testing`) and grants one spell.
- `parseGmInput(input)` and `gm-contexts.ts`: read a GM input back into its parts, and filled GM
  contexts for the GM input specs. `gm-contract.ts`: `POLICY_PRECEDENCE_RULE`, the GM contract's
  policy precedence sentence word for word. `tool-fixtures/`: an input and output for every tool.

Play's `openHostConnection()` (`testing/host-connection.ts`): a `PlayModule` context with no AI
provider, as the MCP server runs it, and the tools of one new client connection
(`HostToolRegistries.connect()`), for the host tool specs. `openPlayingHostConnection()` is the
same after the connection created an `example-fantasy` campaign, imported the scout and opened
the session, with the session's value (`session`) for queries a spec dispatches, such as
`ExplainTurnQuery`.

The MCP server's own helpers (`apps/mcp-server/src/testing/`): `connectHostTools(options)`, the
tools of one connection from a context of `McpServerModule` without stdio, and
`openSessionTools(options)`, the same after `choose_campaign` and `open_session`;
`createServerPaths()`, the server's paths on a temporary database.

## Core and shared helpers

- `createScriptedAgentRuntime()` (`@storywarden/core/testing`, re-exported by play's testing): an
  `AgentRuntime` with no model. Its sessions replay queued runs (`queueRuns`: expected input
  fragments, tool calls, a reply, or a function of the run that can `callTool`) or `respond`;
  `generate` replays `queueOutputs` (or the `generate` option) as JSON text through
  `parseStructuredOutput`, so a bad output rejects with `StructuredOutputError` as an adapter's
  does; `rawReply(text)` scripts a reply that is not JSON. It records everything and fails loudly
  on an unscripted run.
  Every use-case spec drives the GM with it, passed as `agentRuntime` to play's helpers, which
  hand it to `PlayModule` in `AgentRuntimeModule` (`createPlayApplication`). A context built
  without it runs on `UnconfiguredAgentRuntime`, which rejects every run: enough for a spec whose
  GM never runs. A spec that needs the configured provider's adapter passes `ai: AiModule`
  instead; passing both `ai` and `agentRuntime` does not type-check.
- `drizzleDatabaseOn(db)`, `transactionRunnerOn(db)` and `PassThroughTransactionRunner`: what
  `DatabaseModule` provides, on a connection the spec opened, or a runner for writes that go to
  fakes.
- `openTracedDatabase()`, `migrateTheLegacyWay(db)`, `migrationNames()`, `seedCampaign(db, input?)`,
  `seedSession(db, { campaignId })` and `seedEncounter(db, { sessionId })`: see `persistence.md`.
  `holdWriteLock(file, { sql, params, holdAfterSignalMs })` runs a statement in another connection,
  in a worker thread, that holds the write lock until `signal()`: another process on the same file.
  Characters' `seedEncounterEntity(db, { sessionId, id, encounterId? })` writes an entity of a
  session, and `SeededSessionEncounters`, which `CharactersPortsModule.forSpec` binds, answers the
  `SessionEncounters` port from the encounter rows.
- `@storywarden/shared/testing`: `defined(value, description)` instead of a non-null assertion;
  `expect`, Vitest's `expect` with its asymmetric matchers typed `unknown` instead of `any`, for a
  matcher inside an expected object; `notStubbed(path)`, a method that throws until a spec replaces
  it; `runThroughLink(entry, args)`, which runs a built app through a symbolic link to it, from an
  empty folder with an empty environment, and returns its exit code and output.
- `createFakeEventLog()` (`@storywarden/audit/testing`): a `FakeEventLog` that keeps every append in
  `events`, with its visibility and turn. `waitForFrame(lastFrame, check)`
  (`apps/tui/src/testing/`): poll an ink frame until a check passes, after every render and key,
  never a fixed wait; add `afterEach(cleanup)`.

## Fakes

- An `@Injectable()` class types each dependency as its class or port, because Nest injects by
  that type, so its spec cannot pass an object literal
  (`@typescript-eslint/no-unsafe-class-instance-assignment` rejects it). Build the real
  collaborators on an in-memory database, subclass a port where you need a fake one (a port is
  abstract, so its fake is one more adapter: `FakeEventLog extends EventLogRepository`,
  `NoCombatants extends CombatantRemoval`), or replace one method of a real instance with
  `vi.spyOn`.
- A plain function or helper that takes a dependency it does not own types it as
  `Pick<Class, 'method'>` (`appendResourceStateChangedEvent` takes `Pick<EventLogRepository, 'append'>`),
  so its spec passes an object literal annotated with that type. `Pick` keeps only public members,
  which an object literal can match.
- No `as` casts to make a fake fit. Stub the methods a spec must not reach with `notStubbed(path)`.
- To test a private helper, test the layer that owns the behaviour instead: the domain function or
  the shared helper file (`libs/characters/src/application/runtime-subjects.spec.ts`,
  `application/commands/append-runtime-state-events.spec.ts`).

## Tool specs

`libs/<lib>/src/presenters/mcp/<area>.tools.spec.ts` takes the tool class from its context's
fixture (`moduleRef.get(EffectTools)`) and runs the tools through the registry, as the server
does:

```ts
const tools = createToolRegistry([moduleRef.get(SceneTools)], {
  turnContextAvailable: true
}).bind(session);
```

It checks outputs and errors, and the command each tool dispatched, by spying on the handler:
`vi.spyOn(moduleRef.get(UpdateSceneHandler), 'execute')`, then
`toHaveBeenCalledWith(new UpdateSceneCommand(...))`. `cqrs.md` ("Specs") has the handler side.

## Module specs

Every Nest module has a spec next to it (`<lib>.module.spec.ts`, core's
`database.module.spec.ts`, the apps' `tui.module.spec.ts`, `mcp-server.module.spec.ts` and
`module-check.module.spec.ts`). It compiles the real module with `DatabaseModule` on
`:memory:`, `CqrsModule.forRoot()` when the module (or one it imports) has handlers, and the
`*PortsModule.forSpec` modules for the ports others implement, then calls `init()`. It proves the
exports through a consumer: an `@Injectable()` class outside the module that injects every
exported provider, because `moduleRef.get` also finds providers the module does not export. It
then dispatches a command or calls a tool on the real adapters.

## End-to-end specs

`apps/mcp-server-e2e` (target `e2e`, built server and packed extension first) launches the built
MCP server process directly, most with both paths named (`stdioServerLaunch` in
`support/mcp-stdio.ts`). Where a live session of the spec seeds the campaign, the client opens the
same session through the host tools (`openStdioSession`), and the server writes its mechanics in
an implicit turn of its own:

- `host-mode.spec.ts`: started with no argument under an empty temporary home folder, the client
  creates a campaign, imports a character, opens a session and runs a mechanic, whose events carry
  the implicit turn.
- `mcp-stdio.spec.ts`: the real MCP SDK client over stdio, against a temporary srd5e-basic campaign, and
  the `tools/list` snapshot in `src/__snapshots__/tools-list.json`.
- `golden-session.spec.ts`: a whole session from scripted MCP clients on the built server: a chat
  creates a campaign, opens the session, narrates the opening and plays two turns (a hidden check,
  a fight); the TUI's facade resumes the session, its GM advances the fight's round in the
  briefing, in an implicit turn, plays a turn and explains the client's turn with
  its hidden check; a second chat, on a new server process, resumes from the stored story, plays a
  turn and wraps up. It reads the events back and checks that every event of a tool that writes
  carries its turn; only the models are scripted. No spec plays one session from two processes at
  once, which the engine does not support.
- `legacy-database.spec.ts`: the server adopts a database the runner before Drizzle created, and
  its client plays the campaign's next session on it.
- `shutdown.spec.ts`: the process closes its database when stdin closes and on SIGTERM, SIGHUP and
  SIGINT, and when a host ends it at once on SIGTERM, as Claude Desktop does.
- `default-paths.spec.ts`: started without `--data-file` and `--systems-root`, under a temporary
  home folder, the process opens the database in the data directory `STORYWARDEN_DATA_DIR` names, or
  else in the per-user one, and lists the modules of the systems folder of its install.
- `bundle-contents.spec.ts`: reads the built bundle without starting it, and fails when a module
  of `libs/core/src/ai-providers/` or an AI provider SDK is in its source maps, or an SDK is
  imported by its chunks.
- `claude-desktop-extension.spec.ts`: unpacks the packed `.mcpb` with `mcpb`'s `unpackExtension`,
  pins its manifest and files, the root `LICENSE` among them and, for each module with a `LICENSE`
  of its own, that `LICENSE` and the module's README, checks that `THIRD_PARTY_NOTICES.md` names
  every npm package the server bundle's source maps name, and the packages of the code rolldown
  marks as its own in the chunks (`support/server-bundle.ts`, which `bundle-contents.spec.ts`
  reads too), with its version and license, and every module with a `LICENSE` of its own, and
  starts its server as Claude Desktop does (the manifest's
  arguments with `${__dirname}` replaced, the folder `/`, a temporary home folder, and once
  through a symbolic link); the server plays from the data directory and writes nothing into the
  extension's folder.

Call `releaseStdioResources` (`support/mcp-stdio.ts`) in `afterEach`.

## Regression guards

These pin what the GM, an MCP client and stored data see. A change that has to edit one of them changes
behaviour; do it only on purpose, and say so in the pull request.

- **Tool order:** `libs/play/src/application/tool-server/tool-providers.spec.ts` pins the
  registration order of all 57 tools (`TOOL_PROVIDERS`), the 56 without a turn context (only
  `record_narrative_influence` needs one), and that every tool's fixture parses, parses
  idempotently and converts to JSON Schema. `libs/play/src/presenters/mcp/host-tool-registries.spec.ts`
  pins play's 31 host tools, which the MCP server lists before them.
- **Tool contracts:** the `tools/list` snapshot. It sorts tools by name, so it does not pin order.
  Re-baseline it with `npx nx e2e @storywarden/mcp-server-e2e -- src/mcp-stdio.spec.ts -u` and
  review the diff: it is exactly what an MCP client sees. It holds the 88 tools the MCP server
  serves: the 31 host tools and the 57 session tools.
- **Golden session:** `golden-session.spec.ts`.
- **Tool events in their turn:**
  `libs/play/src/application/tool-server/tool-providers.turn-events.spec.ts` calls every tool in
  one GM turn and checks that each event they append carries the turn; a tool it does not call
  fails it. Its second scenario calls every read-only tool outside a turn and checks that no row
  changed but the event log, where only `rules_lookup` is logged, with no turn.
  `gm-tool-registries.spec.ts` checks that an external GM's calls of tools that write outside a
  turn share one implicit turn, that a read-only call opens none, and that a turn begun while a
  call still writes waits for the call; the internal GM's compositions' specs
  (`narrate-opening.handler.spec.ts`, `wrap-up-session.handler.spec.ts`,
  `play-turn.handler.spec.ts`) check the same for its calls.
- **Module check:** `npm run module:check` over every module in `systems/`.
- **Type-level checks:** each `@ts-expect-error` in `libs/core/src/mcp/tool.decorator.spec.ts`
  fails `npm run check` if TypeScript stops rejecting a tool whose types do not match its schemas.
- **Forbidden terms:** `tools/architecture/src/forbidden-terms.spec.ts` (below).

## Architecture specs

`tools/architecture/src/` (`npx nx test @storywarden/architecture`) takes the rules from the
configuration ESLint resolves out of `eslint.config.mjs` and lints probe files with them, so it pins
what `npm run lint` applies:

- `module-boundaries.spec.ts`: one `scope:` and one `type:` tag per project, every tag in a
  constraint, no cycle, forbidden imports fail, deep imports and imports of apps fail, every
  exported entry point passes.
- `layers.spec.ts`: the layer rule, the testing rule and the module-example rule; no folder inside a
  layer named like a layer.
- `no-type-import-injection.spec.ts`: the local rule that keeps an injected class out of
  `import type`.
- `forbidden-terms.spec.ts`: no file git tracks or would track, outside `docs/history/`, names the
  project's earlier working name, the trademark the 5e module avoids or a link into the private
  issue tracker, in its text or its path. It reads the files, not the ESLint configuration, and
  the project's `test` target takes every file git does not ignore as an input.

The boundary rule reads the project graph Nx caches, so the specs build it first.
