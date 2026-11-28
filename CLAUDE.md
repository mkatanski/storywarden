# Storywarden

Instructions for coding agents working in this repo. `AGENTS.md` is a symlink to this file, so
Claude Code and Codex read the same text.

## Project

Storywarden is a local, terminal-first AI game master platform built with:

- TypeScript
- SQLite
- Codex SDK
- a local MCP server for deterministic tools

The npm package, the MCP server name and the default data folder (`.codex-dm-data`) still use
the project's earlier name, `codex-dm`.

The core product goal is one strong GM voice on top of deterministic mechanics, persistent state, and auditable tool use.

## Current Status

Platform `v1` and the platform-readiness epics are implemented on `main`.

What is done:

- Codex SDK live GM runtime
- deterministic MCP tool bridge
- SQLite persistence
- versioned system modules in `systems/<system-id>/<version>/`
- system-owned starter templates in `systems/<system-id>/<version>/templates/characters/`
- campaign pinning to one exact system module version
- file-backed campaign policy and prompt override loading
- owner audit plumbing and `/audit`
- prompt-assisted character creation plus YAML export/reload
- structured resolution for checks, saves, attacks, and contests
- passive / auto / hidden-roll resolution paths
- resource, effect, recovery, combat, and cadence runtime state
- narrative refs, relationships, consequences, threads, and narrative influence audit
- author-facing module validation and example execution harness
- a focused, SRD-backed D&D slice, `systems/dnd5e-basic/1.0.0/`: Fighter and Cleric at levels 1-3, a bounded set of species and backgrounds, starter equipment, selected spells and starter monsters

What is not done yet:

- D&D content beyond that slice: more classes, species, spells, monsters, items and progression
- manual live-play proof of the `dnd5e-basic` slice through the GM runtime
- vector retrieval
- plugin/hybrid system-module execution: loading code that a system module ships, at runtime. `libs/plugins/` holds only built-in provider code that is compiled into the apps and registered in `libs/game-systems/src/infrastructure/built-in-advancement-providers.ts`

Do not describe the repo as having a finished D&D game. It has a finished platform and a first, narrow D&D slice. `docs/current-state.md` has the details.

## Move to NestJS and Nx

The repo is moving to an Nx monorepo of NestJS apps (`apps/`) and bounded-context libraries (`libs/`). Phase 1 has landed: the toolchain (SW-74), the move of the code into the apps and libraries, with NestJS file names and imports without `.js` (SW-75), the boundaries, enforced with Nx tags and a layer rule inside each library (SW-76), and type checking with TypeScript project references (SW-102). Phase 2 turns every library into a Nest module. SW-77 put the core on Nest: `ConfigModule`, `DatabaseModule` and `AiModule`, and one application context of `PlayModule` behind every runtime entry point. SW-78 converted audit and rules: each is one Nest module whose repository ports, abstract classes in `application/ports/`, are bound to their SQLite adapters. SW-79 converted game-systems: `GameSystemsModule` provides the built-in advancement providers and `GameSystemRegistry`, which loads each pinned module once per process. SW-80 converted characters: `CharactersModule` provides its repositories and services as singletons that take the campaign or session of each call (`CampaignContext`, `SessionContext`; a context value carries only identity, section 5.2 of the design) and read the pinned module's definitions through the `CharactersSystemSource` port, and since SW-83 its advancement and legality lookups through the `CharacterRulesLookups` port. SW-81 converted combat and checks the same way: `CombatModule` and `ChecksModule` provide singleton services that take the session or campaign of each call and read the pinned module through `CombatSystemSource` and `ChecksSystemSource`, and `CombatantRemover` serves characters' `CombatantRemoval` port. SW-82 converted campaigns and narrative the same way: `CampaignsModule` and `NarrativeModule` provide their repositories and services as singletons, narrative reads the pinned module's narrative definitions through the `NarrativeSystemSource` port, and checkpoint saving moved into campaigns. SW-83 converted play: the tool classes are providers of their contexts' modules whose methods take the session of each call, `TOOL_PROVIDERS` fixes their order, `PlayModule` provides play's use cases as singletons, and the hand-written scope classes are gone, so dependency injection builds the whole object graph. SW-85 put the MCP server on an application context of its own: `McpServerModule.forSession(args)` imports `PlayModule` for the one session its arguments name, and a thin wrapper over the MCP SDK serves that session's tools on stdio. SW-84 put the TUI and module-check on application contexts of their own root modules, `TuiModule` (which imports `PlayModule`) and `ModuleCheckModule` (game-systems alone), and the TUI's paths became providers.

Phase 3 moves persistence to Drizzle (section 8 of the design). SW-86 laid the foundation: the Drizzle schema of every table in core, Drizzle's migration history with the old one adopted, the Drizzle client next to the connection, and audit's adapters on Drizzle. SW-87 to SW-90 move the other libraries' adapters by the conventions in section 8.2, "Repositories on Drizzle".

Phase 4 puts each context on CQRS (section 7 of the design): every write a command, every read a query, each with its handler, and the domain rules in aggregates, entities and value objects. SW-91 converted checks as the pilot; section 7.7, "Commands, queries and the domain model", holds the conventions, and the `nestjs` skill's CQRS reference starts with the repo's rules. SW-95 converted campaigns: the `Campaign` and `Session` aggregates hold the pin, the policy versions and the session lifecycle, and play dispatches the campaigns commands and queries, so the facade's `createCampaign`, `listCampaigns` and the session's `policy` return promises. SW-96 converted rules, game-systems and audit, so the facade's `listSystems` and the session's `searchRules`, `getAudit` and `explainTurn` return promises too.

- `docs/architecture/nest-nx-target.md` is the agreed design: the Nx layout, tags and the layer rule, the context map, file and class names, Nest modules and ports, how the campaign and session scopes map onto singletons, the MCP tool order, CQRS, transactions and the test layout. Where a later issue's text and this document disagree, the document wins.
- `docs/architecture/nest-nx-file-map.csv` is the archived map of the move: every file of the old `src/` and `tests/` folders and its new path, with what later phases do to it. SW-98 deletes it.
- `docs/architecture/nest-nx-spike.md` records the toolchain spike: the build, the tests, the MCP launch, decorators, Drizzle, ESLint and CI, with measurements and the configuration to use. Section 14 of the design takes its decisions.
- The repo skills below describe the target framework and toolchain.

## Repo Skills

Skills live in `.claude/skills/<name>/`. Each has a lean `SKILL.md` and its depth in `references/`.

- `nestjs`: modules, providers and dependency injection, abstract-class ports, standalone application contexts, lifecycle and shutdown, `@nestjs/cqrs` (commands, queries, events, sagas, aggregates), DDD layers inside a feature, `nest-commander`, MCP servers on Nest, testing with `Test.createTestingModule`, and file naming.
- `nx`: workspace layout, project configuration, inferred tasks, tags and `@nx/enforce-module-boundaries`, generators, `@nx/vitest`, TypeScript project references, caching, `nx affected` and CI.

Use the matching skill before you write NestJS or Nx code or configuration. Add a new skill only for a workflow that repeats, and keep `SKILL.md` short.

## Core Invariants

- One campaign pins exactly one `systemModuleId` and one exact `systemModuleVersion`.
- Prompts live outside code and resolve in this order:
  - campaign override
  - system locale
  - system default locale
- Campaign policy is file-backed and versioned.
- Durable mechanics and state changes go through deterministic tools.
- Rules lookups must stay scoped to the active module pack.
- Missing pinned policy files for existing campaigns are an error.
- Filesystem-derived ids and locale segments must be validated before path use.
- Hidden mechanics must be persisted with visibility metadata and remain available to `/audit`.
- `scene.openThreads` stay ephemeral scene framing; durable narrative state lives in Epic 7 tables.
- Narrative state uses typed refs and semantic mutations, not arbitrary graph patches.
- Module `examples/` are authoring-only and must not affect runtime boot. The code structure guarantees this: example loading and validation live in `libs/game-systems/src/application/authoring/`, the example harness in `libs/play/src/application/module-examples/`, which only specs import, and the module loader has no examples section or flag.

## Key Paths

Runnable programs live in `apps/`, one library per bounded context in `libs/`, each an Nx project named `@storywarden/<name>` (`docs/architecture/nest-nx-target.md`, sections 1 to 3). Inside a library, `src/` has four layers as folders: `domain/` (types, schemas, pure rules), `application/` (services, ports, rule classes), `infrastructure/` (Drizzle and SQLite repositories, file loaders, adapters) and `presenters/mcp/` (the GM's tools), plus `testing/` (fakes, seeds and fixtures for specs), the library's module files at its root (its Nest module), and `index.ts`, its public API. File names carry their role (`start-combat.handler.ts`, `drizzle-turn.repository.ts`, `combat.tools.ts`, `combat.types.ts`); class names still follow the old layout until phase 2.

- `apps/tui/` (`scope:tui`): the ink terminal app (`npm run dev`), a thin client of `@storywarden/play`. `src/main.tsx` resolves the paths the app runs with (`AppPaths`: the `systems/` folder and the built MCP server) from its own location, three folders below the workspace root both in `src/` and in its bundle, and creates the application context of its root module, `TuiModule` (`src/tui.module.ts`, which imports `PlayModule.forRoot` with the environment and those paths, so the use cases never compute a path from their own file). It takes the facade from the context (`StorywardenService.open()`), renders the ink app over it, and closes the context when the TUI exits, on the forced exit (a second Ctrl+C while the GM thinks) and on SIGTERM, SIGHUP or SIGINT (`enableShutdownHooks`). `commands/` (parser and command catalog), `controller/` (`createTuiController(storywarden)`: state machine, routing, dialog), `presenters/` (all player-facing text), plus components and hooks. A future web app would be `apps/web/`
- `apps/mcp-server/` (`scope:mcp-server`): the MCP stdio server process that Codex launches, the composition root of its process. `src/main.ts` parses the arguments (`parseMcpServerArgs` from play), starts the server and closes its application context when Codex closes stdin, on SIGTERM, on SIGHUP and on SIGINT. In `server.ts`, `createMcpServer` creates the context of `McpServerModule.forSession(args)` (`mcp-server.module.ts`, which imports `PlayModule` on the session's database file and `CampaignsModule`) with `StderrLogger` (Nest's console logger on stderr, because stdout carries the protocol), and `startMcpServer` serves from it. Its providers: `McpServerArgs`, the arguments; `SessionTools`, the session's provider, which checks the campaign, its pin and the session, runs the startup step and builds the session's registry with the turn read from the turn context file at each call; and `StdioServer`, the thin wrapper over the MCP SDK, which registers every tool of that registry in order and closes with the context. Its `testing/` folder has `openToolRegistry` and `openMcpProcessRegistry`, the registry without stdio
- `apps/module-check/` (`scope:module-check`): `npm run module:check`. `src/main.ts` parses its one optional argument, `<system-id>[@<version>]`, with `node:util` `parseArgs`, then creates the application context of `ModuleCheckModule` (`src/module-check.module.ts`: `GameSystemsModule.forRoot` on the systems root it resolves from its own location, and `CqrsModule.forRoot()`, because the app does not import `PlayModule`), dispatches game-systems' `CheckModulesQuery`, prints the report and closes the context
- `apps/mcp-server-e2e/` (`type:e2e`): the specs that drive the built MCP server, target `e2e`: the golden session, the MCP stdio test and its `tools/list` snapshot, how the process closes its database when it stops (`shutdown.spec.ts`), and a turn played on a database the runner before Drizzle migrated (`legacy-database.spec.ts`)
- `libs/play/` (`scope:play`): the use cases, typed operations that know no player text and no slash syntax. In `application/`: `api/` the contract types; `storywarden/` the facade (`StorywardenService`, whose `open()` hands out the `Storywarden` facade with its `CampaignOnboarding` and `SessionHandle` handles, on the application context the app created); `characters/` (`CharacterHandles`, which hands out `CampaignCharacters`); `live-session/` the live session (`LiveSessions`, which opens one with `LiveSessionSetups`, `LiveNarrations` and `SessionHandles`; `SessionStartup`, `SessionAudits`, the GM turn and lifecycle); `live-session/gm/` the GM agent (contract and instructions, turn and lifecycle inputs, context packet, GM session on the AI runtime port); `studio/` the campaign draft agent and `studio.ts` (`LocalStudios`); `tool-server/` the tools of a session: `TOOL_PROVIDERS` (`tool-providers.ts`, every tool class in registration order), `ToolRegistries` (the registry over the tool providers `PlayModule` resolves, per `turnContextAvailable`), the launch of the MCP server process and its arguments, and `McpServerEntry`, the built MCP server the app resolved, which `PlayModule` provides when it is given one; `ports/` `PromptBundles` and `TurnContextFiles`, whose file-system adapters are in `infrastructure/`; `play-contexts.ts` builds the campaign and session context values, the session's `turn` read at each access, so a tool that ignores the turn never reads the turn context file; `module-examples/` runs module examples (only specs import it). At the library root, `play.module.ts` holds `PlayModule`, the root module of the runtime: the core modules, `CqrsModule.forRoot()` (the buses every context's handlers register on, imported only here), every context module, `GameSystemsModule.forRoot({ systemsRoot })`, the global `ContextPortsModule` of `context-ports.module.ts` (it binds the ports one context owns and another implements: characters' `AdvancementProviders` to `BuiltInAdvancementProviders`, the system sources of characters, combat, checks, narrative and rules to game-systems' `Registry*SystemSource` adapters, characters' `CharacterRulesLookups` to `RegistryCharacterRulesLookups` or to the lookups an entry point's `characterRulesLookups` option hands in, which only specs pass, and `CombatantRemoval` to combat's `CombatantRemover`), and play's own providers. `PlayModule.forRoot` takes the environment, the app's paths (`systemsRoot`, and `mcpServerEntry`, which only a context whose live sessions launch the MCP server needs) and the specs' replacements of the agent runtime and the rules lookups. The apps' root modules import it (the TUI's `TuiModule`, the MCP server's `McpServerModule`); specs create an application context of it through `testing/` (`createPlayApplication` in `testing/play-application.ts`): `createLiveSession` (`testing/live-session.ts`, a live session in a context of its own that its `close()` closes) and `openStorywarden` (the facade on a context of its own that its `dispose()` closes); each module example's context comes from its spec (`inMemoryPlayContexts` in `testing/`). `PlayModule` exports what the MCP server's root module injects: the game systems module, `ToolRegistries`, `SessionStartup` and `TurnContextFiles`
- `libs/campaigns/` (`scope:campaigns`): campaigns, canon, checkpoints, campaign files, campaign policy (`domain/policy/`, `infrastructure/campaign-policy.loader.ts`, policy versions), sessions, scene and recap, campaign drafts; the scene tools. On CQRS since SW-95 (section 7.7 of the design): the aggregates `Campaign` (its pin, which never changes, and its `PolicyVersion` entities, one active) and `Session` (its lifecycle, which ends once, and its scene, the `Scene` value object) in `domain/`; the commands in `application/commands/` (create and ensure a campaign, draft and activate a policy version, start, ensure and end a session, update the scene, save a checkpoint, write a campaign draft into canon) and the queries in `application/queries/` (a campaign, the campaign listing, the active policy, a policy diff, the scene, a checkpoint), which play dispatches and the scene tools dispatch; the handlers publish the domain events in `domain/events/`. `CampaignsModule` binds and exports the five repository ports and `CampaignPolicyFiles` (the policy files in each campaign's folder of the data directory, with a new campaign's default policy), bound to their adapters, and provides the handlers; its `testing/` entry point has `createCampaignProviders` (the adapters built with `new`), and specs inside the library open the handlers on real buses with `openCampaigns` (`testing/campaigns-fixture.ts`)
- `libs/characters/` (`scope:characters`): runtime subjects: characters (schema, creation, import/export, reconciliation), resources, effects and recovery, advancement (derived state, and the provider registry mechanics; the provider contract itself is in `application/ports/characters.ports.ts`), owned items and prepared powers, encounter entities; their tools. A character is the aggregate `Character` (`domain/character.ts`: its module sheet, whose version counts each sheet it was given, and its derived cache), which `CharacterRepository` saves as it stands. A subject's resources and effects are the aggregate `RuntimeSubjectState` (`domain/runtime-subject-state.ts`, with the value objects `ResourcePool`, `EffectDuration`, `ReasonCode` and others in `domain/value-objects/`), which records each change as a domain event and reconciles a character's resources with its module and sheet (`domain/state-reconciliation.ts`); `RuntimeSubjectStateRepository` loads it and writes what its events changed (`DrizzleRuntimeSubjectStateRepository`). The character commands (import a template, start a creation draft, answer a creation step, create the character of a completed draft, export and reload its YAML sheet, and the startup repair and reconciliation) and `ListCharactersQuery` serve play's `CharacterHandles`, `SessionStartup` and the character tools; their handlers write through `NewCharacters`, `CampaignSheets` and `CharacterProjections` (`application/characters/`), log the audit entries and the reconciliation in the same transaction and publish the aggregates' events after it, and `CharacterCreation` (`domain/character-creation.ts`) holds the creation rules. The resource, effect and recovery tools dispatch commands (`application/commands/`: spend, restore and set a resource, apply, remove and expire effects, apply a recovery) and queries (`application/queries/`: the runtime state, the expiry evaluation), whose handlers check the scope (`application/runtime-subjects.ts`), log with `append-runtime-state-events.ts` and publish the aggregate's events. A character's items and prepared powers are the aggregate `OwnedCollection` (`domain/owned-collection.ts`, with the `OwnedItem` entity and the `ItemLocation` value object), which `OwnedCollectionRepository` loads and saves; `OwnedCollections` (`application/owned-collections/`) runs each change of it inside the caller's transaction, for the owned item and power commands (grant and move an item, prepare and unprepare a power, run through `CollectionChanges`, which also refreshes the character's projection), a new character's seeding and a sheet reload, and `ListOwnedItemsQuery` and `GetPowerStateQuery` read it. An encounter entity is the aggregate `EncounterEntity` (`domain/encounter-entity.ts`), which `EncounterEntityRepository` loads and saves; its tools dispatch `InstantiateEncounterEntityCommand` and `RemoveEncounterEntityCommand`, whose removal also removes its combatants through `CombatantRemoval` and discards its `RuntimeSubjectState`. Combat calls `CharacterEffectExpiry` and `RecoveryStateService` inside its own transaction. `CharactersModule` binds the nine repository ports and the file ports `CharacterSchemas`, `CharacterCreationConfigs` and `CharacterSheetFiles` (each pinned module's schema and creation config read once per pin, and the YAML sheets in the data directory) to their adapters, and provides the services and handlers; it injects four ports other contexts implement, `CharactersSystemSource`, `AdvancementProviders` and `CharacterRulesLookups` (the advancement and legality lookups of a pin) from game-systems and `CombatantRemoval` from combat. Its `testing/` entry point has `createCharacterProviders` (every provider but the handlers, built with `new`), `openCharacters` and `openCharactersSpec` (the handlers and every characters tool on real buses), `OwnedCollections` with `closeCharacters`, `ModuleCharacterCreation` (the creation rules over a module's files), `CharactersPortsModule.forSpec` (which also binds the rules system source of the `RulesModule` it imports), `StaticCharactersSystemSource`, `charactersSystem`, `StaticAdvancementProviders`, `StaticCharacterRulesLookups`, `charactersCampaign` and `charactersSession`
- `libs/combat/` (`scope:combat`): combat, initiative, travel, rest, and progression state (the "cadence" of the old layout); the combat tools; the one event-sourced context (section 7.4 of the design). Each session's combat is a `CombatSession` aggregate (`domain/combat-session.ts`, with the `Encounter` and `Combatant` entities and one event class per progression record kind in `domain/events/`): `CombatSessionRepository` replays it from the session's progression records, the event store, and saves its new events as records while it updates the projected combat state, the read model, in the same transaction. The fourteen mutating tools dispatch one command each (`application/commands/`), whose handlers run their change through `CombatChanges` (load, the aggregate's method, save, effect expiry and recovery through `ProgressionSideEffects`, the `progression_committed` audit entry, the snapshot) in one synchronous transaction; `get_cadence_state` and play ask `GetCombatStateQuery`; `combatCommandFor` turns a module example's cadence command into its command. `CombatModule` binds the `CombatStateRepository`, `ProgressionRepository` and `CombatSessionRepository` ports to their Drizzle adapters, provides the handlers, `CombatantRemover` (characters' `CombatantRemoval`) and `CombatTools`, and injects `CombatSystemSource` (game-systems). Its `testing/` entry point has `StaticCombatSystemSource`, `createCombatDefinitions`, `combatPin` and `CombatPortsModule.forSpec`; inside the library, `testing/combat-fixture.ts` (`openCombat`, the module on real buses) and `testing/combat-session-history.ts` (`givenHistory`, the aggregate replayed from events) serve its specs
- `libs/checks/` (`scope:checks`): generic mechanical resolution contracts and evaluators, and dice; the dice and check tools; the CQRS pilot (section 7.7 of the design). The check tools dispatch `ResolveCheckCommand`, `ResolveSaveCommand`, `ResolveAttackCommand` and `ResolveContestCommand` (`application/commands/`, exported for play's example harness), whose handlers ask `GetCheckProfileQuery` for the profile, read the subjects through `CheckSubjects`, run the domain rules (`domain/check-resolution.ts` over the value objects in `domain/value-objects/`), append `resolution_resolved` with the session's turn and publish `CheckResolvedEvent` and its siblings. `ChecksModule` provides the handlers, `CheckSubjects` and the two tool classes, and injects `ChecksSystemSource` (game-systems). Its `testing/` entry point has `openChecks` (the handlers on real buses, with a fake event log and the published events) and `closeChecks`, `StaticChecksSystemSource`, `checksCampaign`, `checksSession` and `ChecksPortsModule.forSpec`
- `libs/narrative/` (`scope:narrative`): refs, narrative state, packet projection, and influence hooks; the narrative tools; on CQRS since SW-93. The tools dispatch seven commands (`application/commands/`), whose handlers load and save the aggregates in `domain/`: `RegisteredNarrativeRef`, and `RelationshipState`, `NarrativeConsequence` and `NarrativeThread` on the base `NarrativeState`, which guards the lifecycle (once a state reaches a terminal status, its status never changes again (promotion still can), and a retired ref is not registered again). Each handler logs the changes in the event log inside its transaction and then publishes their events. `list_narrative_state` and play's context packet are the queries `ListNarrativeStateQuery` and `GetNarrativeContextQuery`. A pinned module's narrative kinds are `NarrativeKindCatalog` (`domain/`), which `NarrativeKindCatalogs` compiles once per pin, read through the `NarrativeSystemSource` port that game-systems implements. `NarrativeModule` binds the five repository ports to their Drizzle adapters and provides the handlers, the ref resolver, the state store and `NarrativeInfluenceService`, which play's turn flow calls to finalize, drain and discard pending influences; its `testing/` entry point has `createNarrativeProviders`, `StaticNarrativeSystemSource`, `NarrativePortsModule.forSpec` and the aggregates, which specs elsewhere seed rows with
- `libs/rules/` (`scope:rules`): rules packs, compendium, and rules search; the rules tools. Every lookup reads one pack, whose id the `RulesRepository` port requires; the handlers take it from the campaign's pin. `IndexRulesPackCommand` (play's session startup) indexes the pinned module's pack, `LookUpRulesCommand` (`lookup_rules` and `/rules`) searches it and appends `rules_lookup` with the session's turn, and the compendium tools dispatch `GetCompendiumEntryQuery`, `GetCompendiumRecordsQuery`, `GetRelatedRecordsQuery` and `GetPlayBundleQuery`. `RulesModule` binds the `RulesRepository` port to `DrizzleRulesRepository`, provides the handlers and `RulesTools`, and injects `RulesSystemSource` (game-systems); its `testing/` entry point has `openRules` (the handlers on real buses), `StaticRulesSystemSource` and `RulesPortsModule.forSpec`
- `libs/audit/` (`scope:audit`): event log, turns, turn explanations, and owner audit. A turn starts, records its GM response, completes and fails through `StartTurnCommand`, `RecordGmResponseCommand`, `CompleteTurnCommand` and `FailTurnCommand` (play's GM turn), and `GetOwnerAuditQuery` and `GetTurnExplanationQuery` answer `/audit` and `/explain-turn`. `AuditModule` binds the ports `EventLogRepository`, `TurnRepository` and `ExplanationRepository` to their Drizzle adapters, provides the handlers, and exports the event log and explanation ports, which other contexts write inside their own transactions; its `testing/` entry point has `openAudit` (the handlers on real buses)
- `libs/game-systems/` (`scope:game-systems`): system module discovery, loading, containment, validation, and the capability contract; loading and validation take the advancement provider registry as an argument. `GameSystemsModule.forRoot({ systemsRoot })` (`game-systems.module.ts`) provides and exports `GameSystemsOptions` (that systems root), `BuiltInAdvancementProviders` and `GameSystemRegistry` (`infrastructure/game-system-registry.ts`, the `SystemModuleCatalog` port: `get(pin)` loads and validates a pinned module once per process, `installed()` and `list()` cover every installed module); it imports no context module. `ListInstalledSystemsQuery`, `GetSystemModuleQuery` (which refuses a pin no installed folder matches) and `CheckModulesQuery` (module-check) read the modules; `domain/` holds the diagnostics and the `ModuleRef` value object (`<id>@<version>`). The loader functions are test support (`@storywarden/game-systems/testing`), so the runtime loads modules only through the registry; the authoring checker reads module folders through the `ModuleInspector` port. `application/authoring/` is module authoring: the `module:check` checker, which inspects a module first and then validates its examples, and example loading and validation. `infrastructure/built-in-advancement-providers.ts` assembles the built-in provider registry from `libs/plugins/` as `BuiltInAdvancementProviders`, which implements characters' `AdvancementProviders` port; `infrastructure/system-sources/` holds the adapters that serve other contexts' ports from the registry (`Registry*SystemSource`, and `RegistryCharacterRulesLookups`, the default lookup of a pinned module's provider). `bundled-systems/` holds the specs of other libraries' classes that need a loaded system module
- `libs/core/` (`scope:core`): one library with several entry points: `@storywarden/core/database` (`DatabaseModule`, global, which opens and migrates the one connection of an application context, with WAL and a busy timeout, provides it as `GameDatabase`, the Drizzle client on it as `DrizzleDatabase` and the abstract `TransactionRunner`, and closes it with the context; the Drizzle schema of every context's tables in `src/database/schema/`, the query helpers `selectRows`, `selectRow`, `selectExists` and `runStatement`, row parsing, and the migrations in drizzle-kit's folder format in `src/database/migrations/`, which `runMigrations` applies, adopting a database the runner before Drizzle migrated), `/filesystem` (contained paths), `/config` (env config, and the global `ConfigModule`, which provides it as `AppConfig`), `/ai` (the provider-neutral `AgentRuntime` port, an abstract class in `agent-runtime.port.ts`, the `AiConfig` union in `ai-config.ts`, `create-agent-runtime.ts`, which picks the adapter, `AiModule`, which provides it, and the Codex SDK adapter in `adapters/codex/`; `docs/architecture/ai-adapters.md` explains how to add a provider), `/mcp` (the `@Tool` decorator, the tool registry, the tool contract, and `common.dto.ts`, the tool schemas every area shares) and `/testing` (the scripted agent runtime, `drizzleDatabaseOn` and transaction runners on a connection a spec opened, `openTracedDatabase`, a migrated in-memory database that records every statement it runs, `migrateTheLegacyWay`, and `seedCampaign` and `seedSession`, which write campaign and session rows for specs in libraries that may not import campaigns)
- `libs/shared/` (`scope:shared`): `@storywarden/shared/domain` (the shared kernel: visibility, runtime subject refs, pack-scoped refs and the play context values; the domain bases `AggregateRoot`, `VersionedAggregateRoot`, `Entity` and `ValueObject`), `/util` (errors, JSON schema and JSON pointer helpers) and `/testing` (`defined`, the typed `expect`, `notStubbed`)
- `libs/plugins/dnd5e-srd-v1/` (`@storywarden/plugin-dnd5e-srd-v1`, `scope:plugins`): system-specific code, the advancement-derived-state provider of the D&D 5e SRD modules. Only game-systems imports a plugin; the other libraries receive the registry (through `AdvancementProviders`, or as an argument) and never import a plugin
- `tools/architecture/` (`@storywarden/architecture`, `scope:tooling`): specs that pin the workspace rules through the configuration ESLint resolves: the tags and the dependency constraints, the layer rule, and the local ESLint rule
- `tools/build/`: `app-bundle.ts`, the rolldown config of every app (`apps/<app>/rolldown.config.ts`): one ESM bundle in `dist/`, with each migration's SQL copied to `dist/migrations/<migration>/`; and `vitest-project.ts`, the Vitest config of every project (`vitest.config.mts`). Codex launches `node apps/mcp-server/dist/main.js`; the TUI's build builds the MCP server first (`implicitDependencies`)
- `systems/`: versioned game systems
- `nx.json`, `tsconfig.base.json`: the Nx plugins (`@nx/js/typescript` for `typecheck`, `@nx/rolldown/plugin` for `build`, `@nx/vitest` for `test`, and `e2e` in `apps/*-e2e/`, `@nx/eslint/plugin` for `lint`) and the compiler options (`"module": "preserve"`, legacy decorators with metadata). Each project has a `package.json` (its name, its entry points in `exports`, its tags in `nx`), a `vitest.config.mts`, and a `tsconfig.json` that references its `tsconfig.lib.json` (`tsconfig.app.json` in an app: the code and `testing/`) and its `tsconfig.spec.json` (the specs); the e2e project and `tools/architecture` have one composite `tsconfig.json`. npm workspaces link the projects. TypeScript project references join them: `tsconfig.base.json` sets `composite` and `emitDeclarationOnly`, declarations go to each project's git-ignored `out-tsc/`, and `nx sync` keeps every `references` list in step with the project graph, the root `tsconfig.json` (the solution file) included. The root `package.json` is the Nx project `codex-dm` (`scope:tooling`), which lints the workspace tooling (`tools/build/`, `eslint/`, the config files) and type-checks `tools/build/` and the config files that `tsconfig.tools.json` includes
- `eslint.config.mjs`, `eslint/`: the flat config, with the dependency constraints of `@nx/enforce-module-boundaries`; `layers.mjs`, which generates the layer rule; and `no-type-import-injection.mjs`, the local rule that keeps an injected class out of `import type`

## Layout and Import Rules

- An import from another project names one of its entry points: `@storywarden/<lib>`, `@storywarden/<lib>/testing`, or an entry point of core or shared (`@storywarden/core/database`, `@storywarden/shared/util`, …); never a path into its `src/`, and never an app. Each project's `package.json` maps its entry points to their `index.ts` in `exports`; `tsc` cannot resolve any other path, and lint rejects it (`eslint/layers.mjs` builds the allowed paths from those `exports`).
- Imports inside a project are relative and have no `.js` suffix (`./combat.tools`). Code inside a library never imports its own entry point.
- An entry point's `index.ts` only re-exports. A library exports the module classes, its ports (as values: they are injection tokens), the interfaces and data types, the service classes as types, the functions and the tool classes other projects use; its `Drizzle*` adapter classes and anything else only specs elsewhere need go to `testing/index.ts`.
- Only specs and `testing/` folders import a `testing/` folder or a `/testing` entry point. An app has no entry points: its test helpers sit in `apps/<app>/src/testing/`.
- Specs sit next to their subject as `<subject>.spec.ts` (`<subject>.<aspect>.spec.ts` when there are several, `.spec.tsx` for ink components). Specs never build paths from `process.cwd()`, because Nx runs each project's tests in its own folder: they take the systems root from `@storywarden/game-systems/testing` and other files relative to `import.meta.url`.
- Each project has one `scope:` tag and one `type:` tag in its `package.json`. `@nx/enforce-module-boundaries` in `eslint.config.mjs` holds which tags may depend on which (`docs/architecture/nest-nx-target.md`, section 1.4) and reports any cycle between projects. Specs count: a spec may import only projects its own project may depend on. The contexts form one acyclic chain: audit ← rules ← characters ← {combat, checks, campaigns} ← narrative ← game-systems ← play. Only game-systems imports a plugin; the TUI imports only play and shared. A new edge is one tag in one constraint, and must keep the graph acyclic.
- The layer rule inside a library (section 1.6), generated by `eslint/layers.mjs`: `domain/` imports only `domain/`, values only from `@storywarden/shared/domain` and `/util`, other projects only with `import type`, and no package but `zod` and `@nestjs/cqrs`; `application/` imports `domain/`; `infrastructure/` imports `application/` (the ports it implements) and `domain/`; `presenters/` imports `application/` and `domain/`; only the module files and `index.ts` import `presenters/`, and no layer imports its library's `index.ts` or module files. `testing/` and specs may import any layer, and only specs import play's `application/module-examples/`. No folder inside a layer carries a layer's name, and no index, module or entry file inside a layer has a folder next to it.
- A new app or library needs a `package.json` with its name, `exports` and tags, a `tsconfig.json` with its `tsconfig.lib.json` (or `tsconfig.app.json`) and `tsconfig.spec.json`, and a `vitest.config.mts`, like its siblings; run `npm install` so the workspace link exists, and `npx nx sync` for the project references.
- A port that a Nest provider stands for is an abstract class with abstract members only, the injection token; its adapter `extends` exactly one port (`CodexRuntime extends AgentRuntime`), because `@typescript-eslint/no-unsafe-class-instance-assignment` rejects any other value where the port is expected, an object literal included. A class that serves several ports extends none: each port gets a delegating adapter, bound with `useClass`. A value under a class token is an instance built with `new`. Import an injected class as a value (`docs/architecture/nest-nx-target.md`, section 4.2).
- Each context library's tool classes, in `presenters/mcp/`, are `@Injectable()` providers of its module and exported from it; each `@Tool` method takes the parsed input and the call's `SessionContext`, and `createToolRegistry(tools, { turnContextAvailable })` lists them (`docs/architecture/nest-nx-target.md`, section 6).
- In every library, a repository is an `@Injectable()` adapter in `infrastructure/persistence/` that extends its port `<Name>Repository` in `application/ports/`: `Drizzle<Name>Repository`, which injects `DrizzleDatabase` and builds its queries by section 8.2 of the design. The library's Nest module binds the port with `useClass` and exports the port. A service is an `@Injectable()` singleton that takes its dependencies one by one, typed as their classes or ports, and the campaign or session as the first parameter of each method that reads one (section 5.2 of the design). `docs/architecture/classes-and-modules.md` has the conventions. A rule that spans two libraries is a named class owned by one library, never code in play's wiring.

## How To Work Safely

- Never push to `main`. Work on a branch and open a pull request; the repo allows squash merges only, and the pull request title becomes the commit subject on `main`. `.githooks/pre-push` blocks pushes to `main` once `git config core.hooksPath .githooks` is set.
- Preserve the separation between storytelling and mechanics.
- Keep system-specific behavior in system modules, not in core runtime code. System-specific code that a module cannot express as data lives in `libs/plugins/` and is registered at wiring time in `libs/game-systems/src/infrastructure/built-in-advancement-providers.ts`.
- If you change an app's root module, the use-cases facade, a play provider, `PlayModule` or a core module, also inspect:
  - `libs/play/src/play.module.spec.ts`, `libs/core/src/{config,database,ai}/*.module.spec.ts` and the module spec of each converted context (`libs/{audit,rules,characters,combat,checks,campaigns,narrative,game-systems}/src/*.module.spec.ts`)
  - `libs/play/src/application/tool-server/tool-providers.spec.ts` and `tool-registries.spec.ts`, and `libs/play/src/application/live-session/session-startup.spec.ts`
  - `libs/play/src/application/live-session/*.spec.ts`
  - `libs/play/src/application/storywarden/storywarden.service.spec.ts`
  - `apps/tui/src/tui.module.spec.ts` and `apps/tui/src/controller/*.spec.ts`
  - `libs/play/src/application/live-session/gm/*.spec.ts`
  - `apps/mcp-server-e2e/src/golden-session.spec.ts`, and `apps/mcp-server/src/mcp-server.module.spec.ts`, whose root module imports `PlayModule`
- If you change rules lookup behavior, inspect:
  - `libs/rules/src/infrastructure/persistence/drizzle-rules.repository.spec.ts`, `libs/rules/src/application/**/*.spec.ts` and `libs/rules/src/rules.module.spec.ts`
  - `libs/play/src/application/live-session/*.spec.ts`
- If you change prompt or policy loading, inspect:
  - `libs/campaigns/src/infrastructure/campaign-policy.loader.spec.ts` and `libs/campaigns/src/application/commands/policy-commands.spec.ts`
  - `libs/play/src/infrastructure/prompt-bundle.loader.spec.ts`
  - `libs/play/src/application/live-session/gm/gm-input.spec.ts`
  - `libs/core/src/ai/adapters/codex/codex-runtime.spec.ts`
- If you change event-log or audit behavior, inspect:
  - `libs/audit/src/infrastructure/persistence/drizzle-event-log.repository.spec.ts` and `libs/audit/src/audit.module.spec.ts`
  - `libs/audit/src/domain/owner-audit.spec.ts` and `libs/audit/src/application/**/*.spec.ts`
  - `libs/play/src/application/live-session/*.spec.ts`
- If you change the Drizzle schema, a migration, the migration runner, the transaction runner or the Drizzle query helpers, inspect:
  - `libs/core/src/database/*.spec.ts` and `libs/core/src/database/schema/schema.spec.ts` (the schema against the baseline, and the newest snapshot)
  - `libs/campaigns/src/infrastructure/persistence/migrations-and-schema.spec.ts`
  - `apps/mcp-server-e2e/src/legacy-database.spec.ts` and `golden-session.spec.ts`
  - section 8.2 of `docs/architecture/nest-nx-target.md`; review every generated migration, and write by hand one that rebuilds a table with a `DEFERRABLE` foreign key or touches an FTS5 table
- If you change narrative-state behavior, a narrative service, port or adapter, or `NarrativeModule`, inspect:
  - `libs/narrative/src/**/*.spec.ts`, including `narrative.module.spec.ts` and `presenters/mcp/narrative-state.tools.spec.ts`
  - `libs/play/src/application/live-session/*.spec.ts` and `libs/play/src/play.module.spec.ts`
- If you change a campaigns command, query, handler, aggregate, port or adapter, or `CampaignsModule`, inspect:
  - `libs/campaigns/src/**/*.spec.ts`, including `campaigns.module.spec.ts`
  - `libs/play/src/application/live-session/*.spec.ts`, `libs/play/src/application/studio.spec.ts`, `libs/play/src/application/storywarden/storywarden.service.spec.ts` and `libs/play/src/play.module.spec.ts`
  - `apps/mcp-server/src/session-tools.corrupt-turn-context.spec.ts` (which tools read the turn) and `apps/tui/src/controller/*.spec.ts`
- If you change a characters service, command, query, handler, port or adapter, or `CharactersModule`, inspect:
  - `libs/characters/src/**/*.spec.ts`, including `characters.module.spec.ts`
  - `libs/game-systems/src/bundled-systems/characters/*.spec.ts` (the services and the module on real system modules) and `bundled-systems/dnd5e-basic/*.spec.ts`
  - `libs/play/src/application/characters/*.spec.ts`, `libs/play/src/application/live-session/*.spec.ts`, `libs/play/src/application/module-examples/runner*.spec.ts` (the example harness dispatches the resource, effect and recovery commands) and `libs/play/src/play.module.spec.ts`
  - the module specs of the libraries that import `CharactersModule` (`libs/{combat,checks,campaigns,narrative}/src/*.module.spec.ts`), which import `CqrsModule.forRoot()` for its handlers
- If you change a combat or checks service, command, query, handler, port or adapter, `CombatModule` or `ChecksModule`, inspect:
  - `libs/combat/src/**/*.spec.ts` and `libs/checks/src/**/*.spec.ts`, including their `*.module.spec.ts`
  - `libs/game-systems/src/bundled-systems/dnd5e-basic/runtime-mechanics.spec.ts` and `libs/play/src/application/module-examples/runner*.spec.ts`
  - `libs/play/src/play.module.spec.ts`, `libs/play/src/application/tool-server/tool-registries.spec.ts` and `libs/play/src/application/live-session/*.spec.ts`
- If you change MCP tool schemas, a tool class, the `@Tool` decorator or the tool registry, or update `@openai/codex-sdk` / `@modelcontextprotocol/sdk`, inspect:
  - `apps/mcp-server/src/*.spec.ts`: `server.spec.ts` (the registration loop), `mcp-server.module.spec.ts` and the session's specs `session-tools.*.spec.ts`
  - `apps/mcp-server-e2e/src/mcp-stdio.spec.ts` (including the `tools/list` snapshot in `apps/mcp-server-e2e/src/__snapshots__/tools-list.json`)
  - `libs/play/src/application/tool-server/tool-providers.spec.ts` (the registration order of all 57 tools, and the 56 without a turn context)
  - `libs/<lib>/src/presenters/mcp/<area>.tools.spec.ts` for each tool class you change
  - `libs/core/src/mcp/tool-registry.spec.ts`, `tool.decorator.spec.ts` and `tool-contract.spec.ts` for the registry, the decorator and the call contract
  - `libs/core/src/ai/adapters/codex/*.spec.ts`
  - `docs/codex-runtime-notes.md`
- If you change the AI runtime port, the AI config or an adapter, inspect:
  - `libs/core/src/ai/**/*.spec.ts`
  - `libs/play/src/application/live-session/gm/*.spec.ts`
  - `libs/play/src/application/studio/draft-agent.spec.ts`
  - `apps/mcp-server-e2e/src/*.spec.ts`
  - `docs/architecture/ai-adapters.md`
- If you change module authoring contracts, inspect:
  - `libs/game-systems/src/application/authoring/module-check*.spec.ts`, `libs/game-systems/src/application/queries/*.spec.ts`, `apps/module-check/src/main.spec.ts` and `apps/module-check/src/module-check.module.spec.ts`
  - `libs/game-systems/src/infrastructure/system-module.loader*.spec.ts`
  - `libs/play/src/application/module-examples/runner*.spec.ts`
- If you change a plugin, the advancement provider contract or the provider registry, inspect:
  - `libs/plugins/**/*.spec.ts`
  - `libs/characters/src/application/advancement/*.spec.ts` and `libs/characters/src/infrastructure/persistence/drizzle-character-derived-state.repository.spec.ts`
  - `libs/game-systems/src/infrastructure/built-in-advancement-providers.spec.ts`, `game-system-registry.spec.ts` and `libs/game-systems/src/game-systems.module.spec.ts`
  - `libs/game-systems/src/infrastructure/system-module.loader.capabilities.spec.ts`
  - `libs/game-systems/src/bundled-systems/dnd5e-basic/*.spec.ts` and `libs/play/src/application/module-examples/runner.dnd5e-basic.spec.ts`
- If you add, move or rename a project, or change the import rules, inspect:
  - each project's `package.json` (`exports`, tags) and `tsconfig.json`, and `nx show projects`
  - the `depConstraints` in `eslint.config.mjs` and the lists in `eslint/layers.mjs`
  - `tools/architecture/src/*.spec.ts` (`module-boundaries.spec.ts`, `layers.spec.ts`, `no-type-import-injection.spec.ts`)
  - `docs/architecture/nest-nx-target.md` (sections 1.2, 1.4, 1.6 and 10)
- If you change the toolchain (`nx.json`, a project's `package.json`, tsconfig files or `vitest.config.mts`, an app's `rolldown.config.ts`, or `tools/build/`), check:
  - `npm run dev` on a real terminal: the TUI renders and takes keys
  - `apps/mcp-server-e2e/src/*.spec.ts` and `libs/play/src/application/tool-server/launch.spec.ts`, which start or check the MCP server bundle
  - `npm run module:check`, which runs the module-check bundle
  - `docs/architecture/nest-nx-target.md` (section 14) and the `nx` and `nestjs` skills

## Commands

The npm scripts run Nx targets, which Nx caches; add `--skip-nx-cache` to a target to run it again.

- `npm run dev`: `nx run @storywarden/tui:build --tui=false && node apps/tui/dist/main.js`. Nx builds the TUI and the MCP server bundles, then `node` runs the TUI as npm's direct child, so ink owns the terminal. `nx run @storywarden/tui:serve --tui=false` does the same through Nx; without `--tui=false`, Nx's terminal UI takes the keystrokes
- `npm test`: `nx run-many -t test e2e`, every project's specs (`test`) and the end-to-end specs (`e2e`). Play's `test` and the `e2e` target build the MCP server bundle first, which the stdio, golden-session and launch specs use. One project: `npx nx test @storywarden/combat`. Everything after `--` goes to Vitest, and paths are relative to the project: `npx nx test @storywarden/core -- src/mcp -t 'binds each tool'`. Without the `--`, Nx keeps the flags it has itself (`-t`, `-p`, `--exclude`, `--verbose`)
- `npm run check`: `nx run-many -t typecheck`, `tsc --build` for each project, after the `typecheck` of the projects it imports, whose declarations it reads instead of their sources. Each task first deletes the project's `out-tsc/` (`targetDefaults` in `nx.json`), so Nx's cache key decides when a project is checked again: `tsc --build`'s own timestamp test misses changes in other projects. After adding or removing a dependency between projects, run `npx nx sync`, which updates the project references; CI runs `nx sync:check`
- `npm run lint`: `nx run-many -t lint`, ESLint for every project; the root project's target lints only the workspace tooling
- `npm run module:check`: `nx run @storywarden/module-check:check-modules`, which builds the checker and runs it over `systems/`; `npm run module:check -- reference-adventure@0.1.0` checks one module
- `npm run format` and `npm run format:check`: Prettier over every file
- `npx drizzle-kit generate --name <change>`: writes the next migration from a change to the Drizzle schema (`drizzle.config.ts`), into `libs/core/src/database/migrations/`
- `npm run test:watch`: builds the MCP server bundle once, then runs Vitest in watch mode over every project (the root `vitest.config.mts` lists them). The specs that start the MCP server keep using that bundle, so after changing code the server runs, rebuild it (`npx nx run @storywarden/mcp-server:build`) or restart the watch

When an agent runs Nx, Nx prints only a summary and the path of each failed task's log; add `--output-style=stream` to see the output inline.

Nx loads the root `.env` into the environment of every task it runs, tests and `module:check` included. Code reads its configuration from the env object it is given, and only the TUI's entry passes `process.env`, so no spec may read `process.env`: a developer's `.env` must not change a spec.

## Verification

Run these before claiming completion. CI runs Prettier, `nx sync:check` and the same Nx targets (`lint`, `typecheck`, `test`, `e2e`, `build`, `check-modules`): on a pull request the tasks its change affects, on `main` all of them.

- `npm run format:check`
- `npm run lint`
- `npm run check`
- `npm test`
- `npm run module:check`

ESLint uses typescript-eslint `strictTypeChecked`. Do not disable rules with comments or per-file config; fix the type or the code instead.

ESLint also caps production code in `apps/*/src/` and `libs/**/src/` at 150 lines per function and 400 lines per file, not counting blank lines and comments; specs, `testing/` folders and e2e projects are exempt. When code outgrows that, split it by responsibility. Keep the module's path and exports stable so importers don't change, and move the internals into a folder named after the module, as `libs/rules/src/infrastructure/persistence/drizzle-rules.repository.ts` does with `drizzle-rules-repository/`.

## Important Docs

- `README.md`
- `docs/current-state.md`
- `docs/architecture/overview.md`
- `docs/architecture/invariants.md`
- `docs/architecture/classes-and-modules.md`
- `docs/architecture/ai-adapters.md`
- `docs/testing.md`
- `docs/billing-and-auth.md`
- `docs/distribution-notes.md`
- `docs/codex-runtime-notes.md`
- `docs/platform-readiness-epics.md`
- `docs/reference/dm-toolkit-reference.md`
- `docs/roadmap.md`
- `docs/superpowers/specs/2026-04-18-codex-dm-design.md`
- `docs/superpowers/specs/2026-04-18-codex-dm-system-modules-design.md`
- `docs/superpowers/specs/2026-04-19-codex-dm-resolution-engine-design.md`
- `docs/superpowers/specs/2026-04-19-codex-dm-resource-effect-recovery-engine-design.md`
- `docs/superpowers/specs/2026-04-19-codex-dm-combat-time-design.md`
- `docs/superpowers/specs/2026-04-19-codex-dm-module-authoring-support-design.md`
- `docs/superpowers/specs/2026-04-19-epic-7-narrative-state-design.md`
