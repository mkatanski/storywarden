# How Storywarden moved to Nx, NestJS, Drizzle and CQRS (November 2026)

This is a historical record. In November 2026 the code moved from one `src/` tree with a
`tests/` mirror to an Nx monorepo of NestJS apps and bounded-context libraries, its persistence
moved to Drizzle, and every context moved to commands, queries and aggregates. The work ran as
the Linear project "Storywarden on NestJS and Nx", issues SW-72 to SW-98.

The passages below come from the design document of that project, `nest-nx-target.md`, which is
now [`docs/architecture/design.md`](../../architecture/design.md): the description of the code
as it is. They are the parts that
described the move rather than the result: the old-to-new tables, the staging rules, the plan,
and the notes in which each issue recorded how it applied the design. Paths, class names, issue
ids and section numbers are as they were when each passage was written. Many of those paths and
classes no longer exist, and a section number points into the old document, whose numbering the
headings below keep. Only links were updated to the files' current names, and two sentences on
the order of the work were reworded.

The toolchain spike that preceded the move is
[`2026-11-nestjs-nx-spike.md`](2026-11-nestjs-nx-spike.md). The file map,
`nest-nx-file-map.csv`, which gave every file of the old tree its new path, was deleted when the
project ended; git history keeps it.

## Contents

- From the old introduction
- 1.4 How the constraints followed from the old layout
- 1.6 Staging the layer rule
- 2.1 Where every current folder goes
- 2.3 The tool areas before the move
- 5.1 How the old scopes mapped to NestJS
- 5.4 The port bindings each issue added
- 5.7 Keeping the code green during phase 2
- 5.8 Converting a context
- 9.3 Where the end-to-end specs came from
- 9.4 Specs that needed a change for the project graph
- 9.5 The regression guards in every phase
- 10. The file map
- 11. Where every current concept goes
- 12. `CLAUDE.md` and repo skills
- 13. Phases at a glance
- 14. Toolchain decisions from the spike, with the notes of each issue

## From the old introduction

This is the agreed design for moving Storywarden to an Nx monorepo of NestJS apps and
bounded-context libraries (Linear project "Storywarden on NestJS and Nx", issues SW-72 to SW-98).
Every later issue in the project builds on it. Where an issue's text and this document disagree,
this document wins; an issue that changes a decision here updates this document in the same PR.

`CLAUDE.md` and the other files in `docs/architecture/` describe the code as it is. This document
describes where it goes. The file map, `nest-nx-file-map.csv`, gave every
file under `src/` and `tests/` its new path; the phase 1 move (SW-75) followed it.

The toolchain (compiler, bundler, module format, test transform, MCP launch, transactions) comes
from the toolchain spike, SW-73, in [`2026-11-nestjs-nx-spike.md`](2026-11-nestjs-nx-spike.md). Section 14 records what
this design takes from it; nothing else here depends on a toolchain choice.

## 1.4 How the constraints followed from the old layout

How this follows from the rules of the old `src/` layout, which `eslint/boundaries.mjs` enforced
until SW-76 deleted it:

| Old layout                                                    | Target                                                                                  | Why it changes                                                                      |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `actors` → `audit`, `rules`                                   | `characters` → `audit`, `rules`                                                         | renamed                                                                             |
| `cadence` → `actors`, `audit`                                 | `combat` → `characters`, `audit`                                                        | renamed                                                                             |
| `resolution` → `actors`                                       | `checks` → `characters`, `audit`                                                        | new edge `checks` → `audit`: the resolution tools moved in and log to the event log |
| `rules` → none                                                | `rules` → `audit`                                                                       | new edge: the rules tools moved in and log rule lookups                             |
| `campaign` → `actors`, `audit`                                | `campaigns` → `characters`, `audit`                                                     | renamed                                                                             |
| `narrative` → `actors`, `audit`, `campaign`                   | `narrative` → `characters`, `audit`, `campaigns`                                        | renamed                                                                             |
| `game-system` → actors, cadence, narrative, resolution, rules | `game-systems` → the same, plus `plugins`                                               | the built-in provider registry moved from `use-cases/scopes/` into game-systems     |
| `use-cases/` → everything but apps                            | `play` → every context, `core`, `shared`                                                | `play` is today's use cases                                                         |
| `tools/` → domains, infra, shared                             | gone                                                                                    | each tool class lives in its context's `presenters/mcp/`                            |
| `infra/` → shared                                             | `core` → `shared`                                                                       | renamed                                                                             |
| `plugins/` → domains, shared; imported only by use-cases      | `plugins` → `characters`, `rules`, `shared`; imported only by `game-systems`            | see 2.4                                                                             |
| `apps/*` → `use-cases` index, shared                          | `tui` → `play`, `shared`; `module-check` → `game-systems`; `mcp-server` → every context | the MCP server is the composition root of its process                               |

## 1.6 Staging the layer rule

Staging: in phase 1 every repository interface still sits in the same file as its SQLite class,
in `infrastructure/`, and some services call loaders directly. So the rule "`application/` and
`presenters/` do not import `infrastructure/`" starts per library: `eslint/layers.mjs` exports
`LIBRARIES_WITH_PORTS`, empty after SW-76; SW-78 added audit and rules, SW-79 game-systems, SW-80
characters, SW-81 combat and checks, SW-82 campaigns and narrative. Each phase 2 issue moved its
context's repository interfaces to `application/ports/` and put its loaders behind ports or
providers, then added its library to the list. SW-83 put play's file reads behind ports and
deleted the list, so the rule applies to every library. Every other part of the layer rule applies
to every library from SW-76 on.

## 2.1 Where every current folder goes

| Today                                                                                                                      | Target                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `src/apps/tui/`, `mcp-server/`, `module-check/`                                                                            | `apps/<app>/src/`, file names unchanged                                                          |
| `src/domains/audit/`                                                                                                       | `libs/audit/`                                                                                    |
| `src/domains/rules/`                                                                                                       | `libs/rules/`                                                                                    |
| `src/domains/actors/` (characters, state, advancement, owned collections, encounter entities)                              | `libs/characters/`                                                                               |
| `src/domains/actors/runtime-subject.ts`                                                                                    | `libs/shared/src/domain/runtime-subject.ts` (shared kernel)                                      |
| `src/domains/cadence/`                                                                                                     | `libs/combat/`                                                                                   |
| `src/domains/resolution/` (with the dice)                                                                                  | `libs/checks/`                                                                                   |
| `src/domains/campaign/` (campaigns, policy, sessions, scene, checkpoints, canon, drafts and the studio service)            | `libs/campaigns/`                                                                                |
| `src/domains/narrative/`                                                                                                   | `libs/narrative/`                                                                                |
| `src/domains/game-system/`                                                                                                 | `libs/game-systems/`                                                                             |
| `src/use-cases/authoring/` (checker, example loading and validation)                                                       | `libs/game-systems/src/application/authoring/`                                                   |
| `src/use-cases/authoring/examples/` runner, run handlers, runtime (the example harness)                                    | `libs/play/src/application/module-examples/`                                                     |
| `src/use-cases/scopes/advancement-providers.ts`                                                                            | `libs/game-systems/src/infrastructure/built-in-advancement-providers.ts`                         |
| the rest of `src/use-cases/` (facade, live session, GM agent, studio agent, characters use case, api, tool server, scopes) | `libs/play/`                                                                                     |
| `src/tools/<area>.ts` (tool classes)                                                                                       | `libs/<context>/src/presenters/mcp/<area>.tools.ts` (table in 2.3)                               |
| `src/tools/` decorator, registry, contract, error formatting, shared schemas                                               | `libs/core/src/mcp/` (section 6)                                                                 |
| `src/tools/tools-module.ts`                                                                                                | `libs/play/src/application/tool-server/tools.module.ts`; SW-83 replaced it with `TOOL_PROVIDERS` |
| `src/infra/config/`, `db/`, `filesystem/`, `ai/`                                                                           | `libs/core/src/config/`, `database/`, `filesystem/`, `ai/`                                       |
| `src/shared/` (helpers)                                                                                                    | `libs/shared/src/util/`; `visibility.ts` to `libs/shared/src/domain/`                            |
| `src/plugins/dnd5e-srd-v1/`                                                                                                | `libs/plugins/dnd5e-srd-v1/src/`                                                                 |
| `tests/**`                                                                                                                 | next to the code they test, as `*.spec.ts` (section 9)                                           |

The file map has the exact path of every file.

## 2.3 The tool areas before the move

Registration order is the order of this table, as today.

| Today (`src/tools/`)     | Class today               | Target                                                           | Class target              |
| ------------------------ | ------------------------- | ---------------------------------------------------------------- | ------------------------- |
| `dice.ts`                | `DiceTools`               | `libs/checks/src/presenters/mcp/dice.tools.ts`                   | `DiceTools`               |
| `rules.ts`               | `RulesTools`              | `libs/rules/src/presenters/mcp/rules.tools.ts`                   | `RulesTools`              |
| `characters.ts`          | `CharacterTools`          | `libs/characters/src/presenters/mcp/character.tools.ts`          | `CharacterTools`          |
| `scene.ts`               | `SceneTools`              | `libs/campaigns/src/presenters/mcp/scene.tools.ts`               | `SceneTools`              |
| `owned-items.ts`         | `OwnedItemTools`          | `libs/characters/src/presenters/mcp/owned-item.tools.ts`         | `OwnedItemTools`          |
| `powers.ts`              | `PowerTools`              | `libs/characters/src/presenters/mcp/power.tools.ts`              | `PowerTools`              |
| `encounter-entities.ts`  | `EncounterEntityTools`    | `libs/characters/src/presenters/mcp/encounter-entity.tools.ts`   | `EncounterEntityTools`    |
| `runtime-state.ts`       | `RuntimeStateTools`       | `libs/characters/src/presenters/mcp/runtime-state.tools.ts`      | `RuntimeStateTools`       |
| `effects.ts`             | `EffectTools`             | `libs/characters/src/presenters/mcp/effect.tools.ts`             | `EffectTools`             |
| `recovery.ts`            | `RecoveryTools`           | `libs/characters/src/presenters/mcp/recovery.tools.ts`           | `RecoveryTools`           |
| `narrative/state.ts`     | `NarrativeStateTools`     | `libs/narrative/src/presenters/mcp/narrative-state.tools.ts`     | `NarrativeStateTools`     |
| `narrative/influence.ts` | `NarrativeInfluenceTools` | `libs/narrative/src/presenters/mcp/narrative-influence.tools.ts` | `NarrativeInfluenceTools` |
| `cadence.ts`             | `CadenceTools`            | `libs/combat/src/presenters/mcp/combat.tools.ts`                 | `CombatTools`             |
| `resolution.ts`          | `ResolutionTools`         | `libs/checks/src/presenters/mcp/checks.tools.ts`                 | `ChecksTools`             |

Helpers that only one context's tools use move with them: `runtime-subjects.ts`,
`runtime-state-events.ts` and `character-projection.ts` to `libs/characters/src/presenters/mcp/`,
`narrative/schemas.ts` to `libs/narrative/src/presenters/mcp/dto/narrative.dto.ts`. The schemas
every area shares (`schemas.ts`) go to `libs/core/src/mcp/common.dto.ts`.

## 5.1 How the old scopes mapped to NestJS

| Today                                                                                                    | Target                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AppScope` (database, transaction runner, data directory, app-scope modules)                             | the Nest application context of the process: `ConfigModule`, `DatabaseModule` and every context module, all singletons                                   |
| `CampaignScope` (the campaign, its pinned `LoadedSystemModule`, the rules pack, campaign-scope modules)  | no object. Services are singletons and take a `CampaignContext` parameter; definitions come from `GameSystemRegistry` through each context's system port |
| `SessionScope` (session id, `getEventMetadata`, `turnContextAvailable`, `saveCheckpoint`, `ToolsModule`) | no object. Services and tool methods take a `SessionContext` parameter; the rest is in 5.5 and section 6                                                 |
| `AppScope.open(dataFile)` and `close()`                                                                  | `DatabaseModule` opens and migrates in a factory, closes in `onModuleDestroy`; the app calls `app.close()`                                               |
| `createLiveSession` owning its own app scope                                                             | `createLiveSession` creates and closes its own application context                                                                                       |

## 5.4 The port bindings each issue added

A port must be bound as soon as a provider that Nest constructs injects it, or the application
context fails at bootstrap. So SW-77 creates `ContextPortsModule` empty and `PlayModule` imports
it, and each phase 2 issue adds the bindings of the ports its newly converted providers inject, in
the same PR:

| Issue | Adds                                                                                                                                                                                         |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SW-79 | `AdvancementProviders` → `BuiltInAdvancementProviders`; imports `GameSystemsModule`                                                                                                          |
| SW-80 | `CharactersSystemSource` → `RegistryCharactersSystemSource`; `CombatantRemoval` as a stopgap factory, because combat is not a Nest module yet                                                |
| SW-81 | `CombatSystemSource`, `ChecksSystemSource` → their registry adapters; replaces the stopgap with `useExisting: CombatantRemover` and imports `CombatModule`, which exports `CombatantRemover` |
| SW-82 | `NarrativeSystemSource` → `RegistryNarrativeSystemSource`                                                                                                                                    |
| SW-83 | `CharacterRulesLookups` → `RegistryCharacterRulesLookups` (5.2); `RulesSystemSource` → `RegistryRulesSystemSource`, for the rules tools once they read the pack from the call's session      |

SW-80's stopgap built the remover on the shared connection, as `AppScope` did then, until SW-81
replaced it with the alias:

```ts
{
  provide: CombatantRemoval,
  // Replaced by `useExisting: CombatantRemover` in SW-81, when combat becomes a Nest module.
  useFactory: (database: GameDatabase) =>
    new CombatantRemover(new SqliteCombatStateRepository(database.connection)),
  inject: [GameDatabase] // the connection DatabaseModule exports (4.1)
}
```

## 5.7 Keeping the code green during phase 2

Phase 2 converts the contexts in this order: SW-77, then SW-78 and SW-79, SW-80, SW-81 and
SW-82, SW-83. The rules, set by SW-77:

- **One application context.** `openStorywarden`, `createLiveSession`, the MCP tool server and the
  example harness create one application context of `PlayModule` (4.1) through
  `NestFactory.createApplicationContext` and close it when they close today. module-check keeps
  its current `main` until SW-84 gives it `ModuleCheckModule`. They call
  `createPlayApplication` in `libs/play/src/play-application.ts`, a file next to the module: the
  layer rule keeps every layer away from `index.ts` and the module files, and the entry points sit
  in `application/`. That holds while `PlayModule` wires no provider of play's own layers: once
  SW-83 adds them, the import would become a cycle. So SW-83 moves the functions that create a
  context into entry files at the library root, next to `play.module.ts`, which may import every
  layer, and drops `play-application.ts` from the staged root files that `tools/architecture`
  pins (`layers.spec.ts`); SW-84 and SW-85 then hand the context creation to the apps' root
  modules.
- **No fallible work at bootstrap after the database.** Nest closes nothing when a provider fails
  at bootstrap, and the rejected promise gives no context to close. `PlayModule` builds the
  configuration and the agent runtime before it opens the database (section 14, "How SW-77 applied
  it"). A provider built after it, such as a repository that prepares its statements, does no work
  that can fail on data, files or the network in its constructor or factory: preparing a statement
  against the migrated schema fails only on a programming error. Work that can fail runs on first
  use.
- **Scope classes read providers.** Until SW-83, the scope classes stay. They read every provider
  that is already a Nest provider from that context (`app.get<EventLogRepository>(EventLogRepository)`),
  and build the rest with `new`, as today.
- **Each issue converts one library.** It makes the library a Nest module, adds it to
  `PlayModule`'s `imports`, adds its port bindings to `ContextPortsModule` (5.4), adds its module
  spec, and switches the scope classes to read its providers.
- **Tool classes stay hand-built until SW-83.** `ToolsModule` keeps building the tool classes per
  session with `new`. It passes the services it reads from the application context and, where a
  converted service needs one, a `session: () => SessionContext` built from the session scope
  (campaign, pin and session id, with `getEventMetadata()` as the turn). `@Tool`, the registry and
  `invokeTool` in `libs/core/src/mcp/` do not change before SW-83. A phase 2 acceptance rule such as
  "no constructor takes a session id" covers the providers only, not these tool classes. Why: it follows the same rule as
  the scope classes, and the shared tool plumbing changes once, in SW-83.
- **SW-83 finishes it.** It converts `play`, makes the tool classes providers whose methods take
  `(input, session)`, replaces `ToolsModule` with `TOOL_PROVIDERS`, deletes `AppScope`,
  `CampaignScope`, `SessionScope` and `application/scopes/`, and deletes the layer staging list
  (1.6).

One application context and one database connection per process, as today.

## 5.8 Converting a context

The steps of each phase 2 issue that converts a context library. SW-78 (audit and rules, which
have repositories only) wrote them; the steps for services, scope modules and system definitions
come from 4.1, 5.2 to 5.5 and 5.7.

1. **Ports.** Move each repository interface out of its SQLite file into
   `application/ports/<name>.repository.ts` as an abstract class with abstract members only, named
   after its file (`EventLogRepository`). Any other port that a Nest provider will inject becomes a
   `<name>.port.ts` class the same way. The types a port's signatures name move with it, into the
   port file (method inputs) or `domain/` (records, and the schema a record type is inferred
   from), so nothing in `application/` imports `infrastructure/`.
2. **Adapters.** Rename each SQLite class to match its file (`SqliteEventLogRepository`), make it
   `@Injectable()` and let it `extends` its port, call `super()` first, inject `GameDatabase`
   (imported as a value) and read `database.connection`, and mark each member `override`. Its
   constructor prepares statements and does nothing else that can fail (5.7).
3. **Services.** Each service becomes an `@Injectable()` singleton that injects the ports it uses
   and the `TransactionRunner`. What it took from the campaign or session scope in its constructor
   (a campaign or session id, `getEventMetadata`, the pinned module) becomes a `CampaignContext` or
   `SessionContext` parameter of its methods (5.2), and its events carry `session.turn` as their
   metadata, read at the call (5.5). No provider's constructor takes a session id or a system
   module.
4. **System definitions.** A service that reads the pinned module's definitions injects its
   context's `<Context>SystemSource` port (`application/ports/<context>-system-source.port.ts`,
   `abstract get(pin)`), and calls `get(context.system)` where it needs them (5.3). game-systems
   adds the delegating adapter `Registry<Context>SystemSource` over `GameSystemRegistry`, and
   `ContextPortsModule` binds the port to it with `useClass` (5.4).
5. **Module.** Replace the hand-written module classes with one `@Module` in
   `<context>.module.ts` (4.1): the providers of the app-scope module and of the `*CampaignModule`
   and `*SessionModule` classes all become its providers, and those files go. It binds each port
   with `{ provide: Port, useClass: Adapter }` and `exports` the ports and services other libraries
   use. Core needs no import (`DatabaseModule` and `ConfigModule` are global); another context
   module is imported only for a provider that this module's providers inject.
6. **Module spec.** `<context>.module.spec.ts` compiles the module with `Test.createTestingModule`
   on `DatabaseModule.forRootAsync` with an in-memory database. Next to it, the testing module's
   `providers` hold a small `@Injectable()` consumer that injects every export: `moduleRef.get`
   also finds a provider the module does not export, so only an importer proves the exports, and a
   missing one fails the compile with "Nest can't resolve dependencies" (4.3). The spec drives the
   exports once, and provides the ports another context implements with a small global module from
   the library's `testing/` folder (5.4). Specs compile in a helper that records the module and
   close every module in `afterEach`, as `audit.module.spec.ts` does.
7. **Public API.** `index.ts` exports the module, the ports and the injectable services as values,
   and the types of their signatures; `testing/index.ts` exports the adapters (with a `./testing`
   entry in the library's `package.json` if it has none yet).
8. **Layer rule.** Add the library to `LIBRARIES_WITH_PORTS` in `eslint/layers.mjs` and remove it
   from `LIBRARIES_WITHOUT_PORTS` in `tools/architecture/src/layers.spec.ts` (1.6).
9. **Root module.** Add the module to `PlayModule`'s `imports`, bind in `ContextPortsModule` the
   ports its providers inject that another context implements (5.4), and let `play.module.spec.ts`
   resolve the new providers.
10. **Scopes.** `AppScope.fromContext` reads the providers with `app.get<Port>(Port)` and keeps
    them as fields, and `openAppScope` in play's `testing/` builds the same providers on its own
    connection; `CampaignScope` and `SessionScope` stop building the library's scope modules and
    hand on what the app scope read. Every consumer of an old module class takes the provider it
    used, typed as its port or class (`eventLog: EventLogRepository` instead of
    `audit: AuditModule`), in one deps object when it has more than three parameters.
11. **Tools.** The library's tool classes stay hand-built in `ToolsModule` (5.7), which passes them
    the providers it reads from the app scope and, where a converted service needs one, a
    `session: () => SessionContext` built from the session scope (campaign, pin and session id,
    with `getEventMetadata()` as the turn).
12. **Names.** Rename the library's identifiers (3.2) and every use of a renamed port or class in
    the workspace. Specs keep their assertions and build adapters with
    `new SqliteXRepository(gameDatabaseOn(db))` from `@storywarden/core/testing`, calling
    `gameDatabaseOn(db)` once per connection.
13. **Docs.** `CLAUDE.md` (the status, Key Paths and the spec lists),
    `docs/architecture/classes-and-modules.md` ("Nest Modules" and the module table), and a "How
    SW-N applied it" note in section 14.

## 9.3 Where the end-to-end specs came from

| Spec                                            | Today                                                 |
| ----------------------------------------------- | ----------------------------------------------------- |
| `src/golden-session.spec.ts`                    | `tests/e2e/golden-session.test.ts`                    |
| `src/mcp-stdio.spec.ts`                         | `tests/apps/mcp-server/server-stdio.test.ts`          |
| `src/__snapshots__/tools-list.json`             | `tests/apps/mcp-server/__snapshots__/tools-list.json` |
| `src/support/mcp-stdio.ts`, `scripted-codex.ts` | `tests/support/`                                      |

## 9.4 Specs that needed a change for the project graph

The phase 1 move changed only paths and import lines. These specs imported a project their own
project may not depend on; SW-76 changed them, in small commits, when it turned the boundaries on:

- **Campaign and session rows.** About twenty specs in `audit`, `characters`, `combat` and
  `game-systems` create campaigns and sessions through the campaigns repository only to satisfy
  foreign keys. SW-76 added `seedCampaign(db, input?)` and `seedSession(db, { campaignId })` to
  `libs/core/src/testing/game-db-seeds.ts` (plain SQL on the baseline schema, which `core` owns)
  and switched them; a session needs its campaign, so `campaignId` is required. The file map marks
  each of them.
- **`fakes.ts`.** SW-76 split `libs/shared/src/testing/fakes.ts`: `createFakeEventLog` to
  `libs/audit/src/testing/`, `fakeStoredCharacter` to `libs/characters/src/testing/`; `notStubbed`
  stays.
- **The plugin spec** builds its registry with `withLookupCheck(dnd5eSrdV1Provider)` (2.4).
- **`PackScopedRef`** moves to the shared kernel (1.5), so the characters domain types stop
  value-importing `rules`.

Two others only change an import line in the move itself, and the file map says which: the
narrative tools spec imports its tool outputs from narrative's own `testing/`, and the TUI's
real-facade spec imports the scripted runtime through `@storywarden/play/testing`.

## 9.5 The regression guards in every phase

| Guard                                           | Phase 0 (today)                              | From phase 1                                                 | From SW-85                                             |
| ----------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| golden session                                  | `tests/e2e/golden-session.test.ts`           | `apps/mcp-server-e2e/src/golden-session.spec.ts`             | unchanged                                              |
| MCP stdio and the `tools/list` snapshot         | `tests/apps/mcp-server/server-stdio.test.ts` | `apps/mcp-server-e2e/src/mcp-stdio.spec.ts`                  | unchanged; the snapshot file stays byte-identical      |
| tool order (57 with a turn context, 56 without) | `tests/tools/tool-table.test.ts`             | `libs/play/src/application/tool-server/tools.module.spec.ts` | `.../tool-server/tool-providers.spec.ts` (from SW-83)  |
| `module:check`                                  | `npm run module:check`                       | same command, the `check-modules` target (SW-74)             | same command, on a Nest application context from SW-84 |

Every PR in every phase runs them, through `npm test` and CI. A PR that has to change a guard's
assertion is wrong unless its issue says the behaviour changes.

## 10. The file map

`nest-nx-file-map.csv`: one row per file under `src/` and `tests/`,
`old_path,new_path,notes`, sorted by old path.

- `new_path` is the file's path after the phase 1 move. Empty means the move deletes the file;
  the note says why (a file that only re-exports, the old architecture specs, and three fixture
  folders that no test reads).
- `notes` say what the file is (repository, service, module, loader, tools, types, port, rule
  class, functions, spec, test support, fixture) and what later phases do to it: the port a
  repository's interface becomes, the split of a `ports.ts`, the class rename, the `import.meta.url`
  path the move rewrites, and the SW-76 change of 9.4.
- A file that a later phase splits still has one new path, and its note says who splits it.

It was generated, not written by hand: `node tools/nest-nx-file-map.mjs` wrote it from the rules
in that script (folder rules with per-file names for sources; colocation with the subject for
specs; tables for test support). `node tools/nest-nx-file-map.mjs --check` failed unless the CSV
was current and had exactly one row per file under `src/` and `tests/`, every target was under
`apps/` or `libs/`, no two files shared a target, and every test became a `.spec`. `--report`
printed the project edges the map implies and checked them against 1.4 and 1.6.

Why the generator was committed: PRs that merged before the move (SW-41, SW-69 and others) added
or renamed test files. SW-75 re-ran the generator, so new files got rows by the same rules, and the
check proved coverage; then it moved the files and deleted the script (git keeps it). The CSV stays
as the archived map until SW-98 deletes it.

What the move script (SW-75) does with the map:

1. `git mv` every row with a new path; `git rm` every row without one. Commit 1 holds only these.
2. Rewrite imports:
   - Resolve every imported name through barrels (`index.ts` files and the re-export files the map
     deletes) to the file that defines it, then import it from that file's project: through its
     entry point from another project (`@storywarden/...`), by a relative path without `.js`
     inside the same project. One import statement whose names come from different projects
     becomes one line per project; for example `combat.types.ts` gets
     `import type { EffectExpiryContext } from '@storywarden/characters'` and
     `import { runtimeSubjectRefSchema, type RuntimeSubjectRef } from '@storywarden/shared/domain'`.
     A barrel never re-exports a file that left its project: `checker.ts` imports
     `builtInAdvancementProviders` from its new neighbour in `game-systems`, not through
     `play`'s `scopes/index.ts`, which would make a cycle.
   - Move the lines of deleted re-export files into the library's `index.ts`. Create each
     library's entry points and `testing/index.ts` with the exports other projects' specs use.
   - Rewrite every relative `new URL('../…', import.meta.url)` so it points at the same target from
     the new location, and replace `path.join(process.cwd(), 'systems')` in specs with the systems
     root from `@storywarden/game-systems/testing` (9.1). The map's notes mark both.
3. Add the Nx project files, tsconfigs and Vitest configs (section 14).

A file not detected as a rename (below git's 50% similarity) leaves the PR and gets a follow-up
issue, as the project rules say. If the map is wrong for a file, the move stops and reports it.

What `--report` prints on today's tree, and who clears each line:

- **37 test edges the target rules forbid.** 31 specs and helpers in 20 files reach the campaigns
  repositories, 3 lines come from `fakes.ts` and 1 from the plugin spec: SW-76 (9.4). The narrative
  tools spec and the TUI's real-facade spec: the move's import lines (9.4).
- **3 domain value imports.** `advancement.types.ts` and `encounter-entity.types.ts` take
  `packScopedRefSchema` from `rules`: SW-76 moves it to the shared kernel. `combat.types.ts`: the
  move splits its import statement (above).
- **72 imports from `application/` or `presenters/` into `infrastructure/`** (51 type-only
  application imports, 12 application value imports of loaders and file helpers, 9 from
  presenters): the staging of 1.6; each library's phase 2 issue removes its own.

Nothing else; any other line means the map is wrong.

## 11. Where every current concept goes

Nothing of the old architecture survives the project. Each concept, where it goes, and who
removes the old one:

| Concept today                                                                                       | Goes to                                                                                  | Removed by                                                                                |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| top-level split by kind (`src/apps`, `use-cases`, `tools`, `domains`, `infra`, `shared`, `plugins`) | `apps/` and `libs/` by context                                                           | SW-75                                                                                     |
| `#…` aliases and `package.json` `imports`                                                           | `@storywarden/...` import paths                                                          | SW-75                                                                                     |
| `.js` suffixes in relative imports                                                                  | extensionless relative imports                                                           | SW-75 (closes SW-36)                                                                      |
| `tests/` mirror tree                                                                                | colocated specs, `testing/` folders, `apps/mcp-server-e2e`                               | SW-75                                                                                     |
| `eslint/boundaries.mjs`, `eslint/boundaries.d.mts`                                                  | tags and `depConstraints` (1.4), `eslint/layers.mjs` (1.6)                               | SW-76 (SW-75 may switch the old rules off; they match no file after the move)             |
| `tsx` for `npm run dev`, `module:check` and the MCP launch                                          | rolldown bundles run with `node` (section 14)                                            | SW-74                                                                                     |
| `vitest run --no-file-parallelism`, one Vitest config                                               | `@nx/vitest` per project, files in parallel                                              | SW-74 (one config for the root project), SW-75 (one per project), after SW-100 (parallel) |
| `DEFAULT_SYSTEMS_ROOT`, `./migrations/` and the MCP entry found from source files                   | paths each app resolves from its own bundle (section 14)                                 | SW-74                                                                                     |
| `tests/architecture/*`                                                                              | `tools/architecture/` specs and Nx cycle detection                                       | deleted by SW-75, replaced by SW-76                                                       |
| `DOMAIN_ALLOWLIST`, `LAYER_RULES`, `APPS`, `PLUGINS`                                                | the constraints in 1.4                                                                   | SW-76                                                                                     |
| hand-written domain module classes (`AuditModule`, `ActorsCampaignModule`, …)                       | one Nest `<Context>Module` per library                                                   | SW-78 to SW-82                                                                            |
| `AppScope`, `CampaignScope`, `SessionScope`, `src/use-cases/scopes/`                                | Nest application context, singletons, `CampaignContext` and `SessionContext` (section 5) | SW-83                                                                                     |
| `builtInAdvancementProviders` in `use-cases/scopes/`                                                | `game-systems`' built-in registry, a Nest provider                                       | SW-75 (move), SW-79 (provider)                                                            |
| `getEventMetadata`, `turnContextAvailable`, `saveCheckpoint` scope inputs                           | `SessionContext.turn`, the registry's options, the campaigns checkpoint service          | SW-82, SW-83                                                                              |
| `ToolsModule` and its hand-built tool list                                                          | `TOOL_PROVIDERS` and the Nest providers                                                  | SW-83, SW-85                                                                              |
| `@Tool` (TC39) in `src/tools/tool-decorator.ts`                                                     | the same API as a legacy decorator in `libs/core/src/mcp/tool.decorator.ts`              | SW-74                                                                                     |
| `createToolRegistry`, `tool-contract.ts`, `parse-error-message.ts` in `src/tools/`                  | `libs/core/src/mcp/`, the one tool contract of both paths (6.3)                          | SW-75 (move)                                                                              |
| the custom MCP server loop (`apps/mcp-server/server.ts`)                                            | a thin wrapper provider over the MCP SDK on a Nest application context (6.3)             | SW-85                                                                                     |
| `src/use-cases/tool-server/` (persistent tool registry)                                             | `McpServerModule.forSession` and the MCP server's thin wrapper (6.3)                     | SW-85                                                                                     |
| SQL in `Sqlite*` repositories, `prepareRowQuery`                                                    | Drizzle adapters behind the same ports                                                   | SW-86 to SW-90                                                                            |
| `runInTransaction` and the function-typed `TransactionRunner`                                       | the abstract class `TransactionRunner` with `run(work)` (section 8)                      | SW-77 (port), SW-86 (Drizzle)                                                             |
| services that hold domain rules and work on rows                                                    | aggregates, entities, value objects; commands and queries                                | SW-91 to SW-97                                                                            |
| the cadence projector, record appliers, committer                                                   | `CombatSession` with `on<Event>` handlers (7.4)                                          | SW-92                                                                                     |
| `docs/architecture/classes-and-modules.md`                                                          | folded into the final architecture doc and the architecture skill (section 12)           | SW-98                                                                                     |
| `docs/architecture/invariants.md` layer and domain tables                                           | the tags and the layer rule                                                              | SW-76                                                                                     |
| `docs/architecture/overview.md`, `docs/testing.md`, `README.md`, `CLAUDE.md` paths                  | the new paths and commands                                                               | SW-75 (paths), SW-74 (commands), SW-98 (final)                                            |
| this document and the file map                                                                      | the final architecture doc; the CSV is deleted                                           | SW-98                                                                                     |
| `tools/nest-nx-file-map.mjs`                                                                        | nothing                                                                                  | SW-75                                                                                     |

## 12. `CLAUDE.md` and repo skills

`CLAUDE.md` (with `AGENTS.md` as a symlink) stays under about 600 lines. It holds what every agent
needs on every task; depth goes into skills.

**`CLAUDE.md`** gets, as each phase lands:

- the project, its status and the core invariants (as today);
- Key Paths: one line per app and library, with its scope (SW-75, kept current by every issue that
  adds a project);
- the layout and import rules in short: `@storywarden/...` paths, relative imports inside a
  project without `.js`, `index.ts` only re-exports, `testing/` entry points only for specs, the
  layer table of 1.6 in five lines, and where the constraints live (SW-75, SW-76);
- the Nx and npm commands for dev, test, lint, type-check, format and module check (SW-74);
- "How To Work Safely" with every spec list at its new path (SW-75; each later issue updates the
  lists it touches);
- a pointer to the architecture skill and to the `nestjs` and `nx` skills.

**A new skill, `.claude/skills/storywarden-architecture/`**, written by SW-98 with the
`skill-creator:skill-creator` skill, holds the project-specific conventions that are too long for
`CLAUDE.md`: the context map and what each context owns, the suffix table and naming rules,
ports and module wiring, the context values and `ContextPortsModule`, the tool order and the tool
contract, the CQRS conventions from SW-91, the Drizzle repository conventions from SW-86, the
"converting a context" checklist from SW-78, and the test layout. Its `SKILL.md` stays short, with
one reference file per topic.

**The `nestjs` and `nx` skills** keep framework facts. Their paragraphs on this repo point here,
and SW-74 replaces their toolchain option tables with the spike's decisions.

Until SW-98, this document is the reference: phase 1 to 4 issues read it and add to it (SW-78,
SW-86 and SW-91 each add a section).

## 13. Phases at a glance

| Phase | Issue          | What it does with this design                                                                                                                                                                                                  |
| ----- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | SW-74          | toolchain from section 14, the code still in `src/` and `tests/`; legacy `@Tool`                                                                                                                                               |
| 1     | SW-75          | the move driven by the file map (section 10)                                                                                                                                                                                   |
| 1     | SW-76          | tags, constraints and the layer rule (1.4, 1.6); the spec changes of 9.4; `tools/architecture/`                                                                                                                                |
| 2     | SW-77          | core modules, `TransactionRunner` and `AgentRuntime` as abstract classes, shared domain bases and `play-context.ts`, `PlayModule` as the root and an empty `ContextPortsModule`, one application context per entry point (5.7) |
| 2     | SW-78, SW-79   | audit and rules; game-systems, `GameSystemRegistry`, `BuiltInAdvancementProviders` and its binding to characters' `AdvancementProviders`                                                                                       |
| 2     | SW-80          | characters, its system-source binding and the `CombatantRemoval` stopgap (5.4)                                                                                                                                                 |
| 2     | SW-81, SW-82   | combat and checks; campaigns and narrative; checkpoint saving to campaigns                                                                                                                                                     |
| 2     | SW-83          | play, tool classes as providers with the session parameter, `TOOL_PROVIDERS`, the last port binding; scopes deleted                                                                                                            |
| 2     | SW-84, SW-85   | the TUI and module-check on Nest application contexts (module-check parses its arguments with `parseArgs`); the MCP server as a thin wrapper over the MCP SDK (6.3)                                                            |
| 3     | SW-86 to SW-90 | Drizzle, transactions from section 8                                                                                                                                                                                           |
| 4     | SW-91 to SW-97 | CQRS and the domain model (section 7)                                                                                                                                                                                          |
| 4     | SW-98          | final docs, `CLAUDE.md`, the architecture skill, the whole-repo review                                                                                                                                                         |

## 14. Toolchain decisions from the spike

From [`2026-11-nestjs-nx-spike.md`](2026-11-nestjs-nx-spike.md) (SW-73, merged). SW-74 applies them. Each item names the
spike's section.

### Versions and format

- **Versions** (all): Node 26 and npm workspaces; `nx` and every `@nx/*` plugin 24.1.0, upgraded
  together with `nx migrate`; TypeScript `~6.0.3` (typescript-eslint and `@nx/js/typescript` need
  its API); Nest 12.6 and `reflect-metadata` 0.2; rolldown 1.3; Vitest 5.1 on Vite 8.4; MCP SDK v1.
  The Nx plugins are `@nx/js`, `@nx/rolldown`, `@nx/vitest`, `@nx/eslint` and `@nx/eslint-plugin`;
  not `@nx/nest`, whose generators write a CommonJS webpack app.
- **Module format** (1): ESM everywhere, because ink cannot be loaded from CommonJS.
- **Imports without `.js`** (2): `"module": "preserve"` (bundler resolution) in
  `tsconfig.base.json`. Today's `.js` imports still compile under it, so SW-74 switches the
  resolution and SW-75 drops the suffixes.
- **Import paths** (8): the TS solution setup (npm workspaces, project references, `nx sync`,
  `exports` pointing at source; 1.2).
- **Type checking** (2): `tsc` only type-checks (the inferred `typecheck` target,
  `emitDeclarationOnly` for project references); it never emits JavaScript.

### Build and run

- **Build** (1): each app is bundled with rolldown to ESM (`apps/<app>/rolldown.config.ts`, the
  `build` target `@nx/rolldown/plugin` infers). Oxc emits the decorator metadata from
  `tsconfig.app.json`, and `keepNames: true` keeps class names for CQRS. Libraries are not
  buildable. `tui` and `module-check` keep third-party packages external; `mcp-server` bundles
  them for a fast start, except better-sqlite3 (a native addon), `@openai/codex-sdk` (it locates
  its own binary) and Nest's optional packages. Workspace libraries are always bundled from
  source, never external. Fallback: Rspack with `builtin:swc-loader`.
- **Decorators** (6): `experimentalDecorators` and `emitDecoratorMetadata` in every project; TC39
  and legacy decorators cannot share a TypeScript project. `@Tool` becomes a legacy method
  decorator with the same API and all five type-level checks (definitions on the prototype, bound
  per instance by `toolsOf`).
- **Injection by type** (1, 8): inject a class imported as a value; `import type` leaves `Object`
  in the metadata. Guards in 4.3.
- **Source-relative paths** (1, 5): bundling breaks paths computed from a source file's
  `import.meta.url`. SW-74 replaces all three before the first bundle ships:
  - the **systems root** becomes configuration that each app resolves from its own bundle
    (`apps/<app>/dist/` to the workspace's `systems/`) and passes in; specs take it from
    `@storywarden/game-systems/testing`;
  - the **migrations folder** is copied next to each bundle that opens the database
    (`dist/migrations/`), so `new URL('./migrations/', import.meta.url)` holds both in the bundle
    and in specs run from source; phase 3's migrator reads a folder too;
  - the **MCP server entry** is resolved by the TUI app relative to its bundle
    (`apps/mcp-server/dist/main.js`) and given to the session, as a launch option until SW-84 and
    an injection token after (see "How SW-83 applied it").
- **MCP launch** (5): Codex runs `node <workspace>/apps/mcp-server/dist/main.js` with today's
  arguments, no `tsx`. The TUI project lists the MCP server in `implicitDependencies`, so its build
  builds the server too.
- **MCP server** (5): an own thin wrapper over the MCP SDK on a Nest application context with a
  stderr logger, not `@nestjs/mcp` (section 6).
- **Dev loop** (4): `npm run dev` is
  `nx run @storywarden/tui:build --tui=false && node apps/tui/dist/main.js`. Nx's terminal UI
  takes the keystrokes of a task it runs, so it is off, and `node` runs the bundle as npm's direct
  child. Each app's `serve` target depends on `build` and runs the bundle, not the sources (`node`
  cannot run this code: decorators and parameter properties).
- **`module:check`** (4): the `module-check` app gets a `check-modules` target that depends on its
  `build` and takes `{workspaceRoot}/systems/**/*` as an input; `npm run module:check` runs
  `nx run @storywarden/module-check:check-modules`. From SW-84 the CLI runs on a plain Nest
  application context and parses its arguments with `node:util` `parseArgs`, not
  `nest-commander`: 70 ms faster to start, no CommonJS dependency and no peer-dependency override.

### Tests, lint and CI

- **Tests** (3): Vitest 5 on Vite 8 through `@nx/vitest`, with Oxc (no plugin; `unplugin-swc` is
  the drop-in fallback); `test.env.FORCE_COLOR = '0'`, because Nx forces colours; `maxWorkers`
  instead of `poolOptions`; mock implementations that the code calls with `new` become `function`
  expressions; no `--no-file-parallelism` once SW-100 lands. A Nest context costs about 1.4 ms, so
  specs may create one per test. The `test` target of every project whose specs spawn the MCP
  server depends on `@storywarden/mcp-server:build` (9.3).
- **ESLint** (8): one flat config with `nx.configs['flat/base']`, `js.configs.recommended`,
  `tseslint.configs.strictTypeChecked` with `projectService`, `no-extraneous-class` with
  `allowWithDecorator`, `@nx/enforce-module-boundaries` with 1.4, the repo's own rules (template
  expressions, length caps, Prettier last), `eslint/layers.mjs` and
  `local/no-type-import-injection`. Lint runs through Nx, which refreshes the project graph that
  the boundary rule reads.
- **CI** (9): `nx affected` on pull requests and `nx run-many` on `main`, over
  `lint typecheck test e2e build check-modules`; Nx's local cache through `actions/cache`;
  checkout with `fetch-depth: 0` and `nrwl/nx-set-shas`; `nx sync:check` and Prettier as plain
  steps.
- **Transactions and Drizzle** (7): section 8.

### Phase 1 in order

The spike's order, with the layout each step leaves behind:

1. **SW-74** switches to `"module": "preserve"`, then replaces the three source-relative paths,
   then rewrites `@Tool`, turns on the decorator options and launches the MCP server from its
   bundle, in one PR, with the tests that spawn the server running against the bundle. Its
   layout is interim: one app shell per app in `apps/<app>/` (`package.json`, `rolldown.config.ts`
   whose input is today's `src/apps/<app>/main.ts(x)`, and `dist/`), with the project names of 1.2
   (`@storywarden/tui`, `@storywarden/mcp-server`, `@storywarden/module-check`). The code and the
   tests stay in `src/` and `tests/` as one root project with one Vitest config, whose `test`
   target depends on `@storywarden/mcp-server:build`.
2. **SW-75** moves the code into the libraries and the app shells, which turns the root project
   into the projects of 1.2, each with its own Vitest config.
3. **SW-100** fixes the flaky TUI frame wait before tests run in parallel.

### How SW-74 applied it

Where the interim layout forced a choice the items above leave open:

- **The root project** is the root `package.json`, so its Nx name is the package name,
  `codex-dm`. It declares its targets in that file's `nx` key: `test` (inferred by `@nx/vitest`)
  depends on `@storywarden/mcp-server:build`; `typecheck` runs `tsc` (no emit); `lint` runs
  `eslint . --ignore-pattern 'apps/**'`, because the app shells lint their own files.
- **TypeScript** is not yet the solution setup: `tsconfig.json` extends `tsconfig.base.json` and
  includes `src/`, `tests/`, `tools/build/` and the rolldown configs. `@nx/js/typescript` is not
  registered, because it infers no target for the workspace root. SW-75 adds both with the
  libraries.
- **The bundles** come from one helper, `tools/build/app-bundle.ts` (`defineAppBundle`), which
  also copies the migrations. Only the TUI has a `serve` target: the MCP server needs a session's
  arguments, and `check-modules` runs module-check.
- **The paths** an app resolves from its bundle reach the use cases as `AppPaths`
  (`systemsRoot`, `mcpServerEntry`) in the options of `openStorywarden` and the live session;
  `checkInstalledModules` takes `systemsRoot`. Since SW-84 the app hands them to
  `PlayModule.forRoot`, which provides `GameSystemsOptions` and `McpServerEntry`. Both app entries and their bundles sit three
  folders below the workspace root, so one relative URL serves the sources and the bundle. Specs
  take the paths from `tests/support/systems-root.ts` and `tests/support/app-paths.ts`, which the
  file map sends to game-systems' and play's `testing/`.
- **The local ESLint rule's spec** is `tests/architecture/no-type-import-injection.test.ts` until
  the move; the file map sends it to `tools/architecture/`, which SW-76 makes a project.
- **Tests** run their files in parallel on two workers (`maxWorkers: 2`), as SW-100 left them.
- **CI** runs `lint typecheck test build check-modules`, one task at a time (`--parallel=1`):
  on the 2-vCPU runner the two test workers use both CPUs, and lint and type checking beside
  them only slowed the tests down (Nx step 142 s with three tasks at once, 91 s with one). It has
  no cache step: Nx 24 binds its local cache to the machine, so it refused the `~/.nx` that
  `actions/cache` restored on another runner ("unrecognized artifacts"); SW-101 decides how CI
  reuses task results. SW-75 adds `e2e` with `apps/mcp-server-e2e`.

### How SW-75 applied it

Where the move forced a choice the items above leave open, or had to deviate:

- **Type checking without project references (yet).** The import paths resolve as 1.2 says: npm
  workspaces (`apps/*`, `libs/*`, `libs/plugins/*`, `tools/architecture`) link every project, and
  each project's `package.json` maps its entry points to source in `exports`, which bundler
  resolution, Vite and rolldown all read. Project references and `composite` wait for SW-102: until
  SW-76 changes the specs of 9.4, the project graph has cycles through specs and `testing/`
  (audit and characters with campaigns, shared with audit and characters through `fakes.ts`, the
  plugin with game-systems), and neither TypeScript references nor Nx's `^typecheck` may form a
  cycle. So each project has one `tsconfig.json` (its `src/`), and `@nx/js/typescript` infers
  `typecheck` as `tsc --noEmit`, which also checks the sources the project imports from others.
  `nx sync` has nothing to keep current yet.
- **The root project stays, for the workspace tooling.** The root `package.json` is still the Nx
  project `codex-dm`, with explicit `lint` and `typecheck` targets over `tools/build/`, `eslint/`
  and the config files. The root `tsconfig.json` includes every `rolldown.config.ts` and
  `vitest.config.mts`, with `allowImportingTsExtensions`: the configs import their helpers in
  `tools/build/` by the `.ts` name, as Vite's native config loader requires, and no library code
  falls under that option.
- **Vitest.** Every project's `vitest.config.mts` calls `defineProjectTests` from
  `tools/build/vitest-project.ts` (specs `src/**/*.spec.{ts,tsx}`, two workers, `FORCE_COLOR=0`).
  `nx.json` registers `@nx/vitest` twice: `test` outside `apps/*-e2e/`, `e2e` inside. Specs read
  files outside their project, so those files are inputs: `targetDefaults` add `systems/**` to both
  targets, the TUI's `test` adds the README (its command catalog spec reads it), and
  `tools/architecture`'s `test` adds `eslint/**` (its spec imports the local rule).
  `tools/build/**` joins `sharedGlobals`. The root `vitest.config.mts` lists the projects for
  `npm run test:watch`; `@nx/vitest` skips it.
- **`tools/architecture` is a project already** (`package.json` with its tags, `tsconfig.json`,
  `vitest.config.mts`), because the map moves the spec of the local ESLint rule there and it must
  keep running; SW-76 adds the specs of 9.6.
- **The old boundary rules are off.** `eslint.config.mjs` no longer builds the blocks of
  `eslint/boundaries.mjs`, whose patterns match only `src/` and the `#` aliases; SW-76 deletes the
  file with the tags and the layer rule. The length caps cover `apps/*/src/` and `libs/**/src/`,
  without specs, `testing/` folders and e2e projects, as they covered `src/` before.
- **Mocks follow the module their consumer imports.** Specs that mock a core module mock its
  entry point (`@storywarden/core/database`, `@storywarden/core/ai`), through which play imports
  it. `apps/mcp-server/src/server.spec.ts` mocks play's persistent tool registry by its file path,
  because play's session registry imports that file directly; SW-85 moves the spec next to its
  subject.
- **Not detected as renames.** The squash merge cannot see 13 of the 588 moved files as renames:
  the barrels whose every line is a path that changed (the eight domain `index.ts` files, the
  use-cases index, `scopes/index.ts`, the TUI's `markdown/index.ts`, `tests/tools/tool-fixtures.ts`)
  and `libs/core/src/config/env.ts`, a 12-line file whose four import lines changed.

### How SW-76 applied it

Where turning the boundaries on forced a choice the sections above leave open:

- **Only the code of each project.** The `@nx/enforce-module-boundaries` block matches
  `{apps,libs,tools}/**/src/**`. A project's config files (`rolldown.config.ts`,
  `vitest.config.mts`) import their helpers from `tools/build/` by relative path, which belongs to
  the root project, and the rule would report that as an import across projects. Each project
  still lints its own config files, with every other rule.
- **Entry points in lint, not only in `tsc`.** The boundary rule stops at an import it cannot
  resolve to a project, so a deep import (`@storywarden/characters/src/...`) or an import of an
  app passed it. `eslint/layers.mjs` reads the `exports` of every workspace `package.json` and
  allows `@storywarden/*` imports only of those entry points, in every file of `src/`, specs and
  `testing/` included (1.2).
- **The root project carries tags** (1.2), so every project has one `scope:` and one `type:` tag.
- **The architecture specs read the resolved configuration** (9.6). `tools/architecture` may import
  no other project, and the files in `eslint/` belong to the root project, so its specs no longer
  import the local rule by relative path, and `eslint/no-type-import-injection.d.mts` went with
  that import. The boundary rule reads the project graph Nx caches, so the specs build it first
  (`createProjectGraphAsync` from `@nx/devkit`) and run under plain `vitest` too. The `test`
  target of `tools/architecture` adds as inputs what the specs read: `eslint.config.mjs`, the root
  and app manifests, and `libs/**`.
- **Spec-only folders** (2.2) are a list in `eslint/layers.mjs`, `SPEC_ONLY_FOLDERS`, so the
  module-example pattern and the layer patterns of play's files share one setting of the rule.
- **Violations.** Beyond the specs of 9.4, the layer rule found only the two value imports of
  `packScopedRefSchema` in the characters domain, which the move to the shared kernel removed.
  The plugin now depends on `characters` and `shared` alone; its constraint still allows `rules`.
- **The project graph is acyclic.** No import in code, specs or `testing/` forms a cycle, and the
  implicit dependencies (the TUI and the e2e project on the MCP server) point one way, so SW-102
  can switch type checking to project references.

### How SW-102 applied it

The TS solution setup of 1.2, now that the project graph has no cycle:

- **Configs.** `tsconfig.base.json` sets `composite` and `emitDeclarationOnly` instead of
  `noEmit`. Each app and library has a `tsconfig.json` with `files: []` that references its
  `tsconfig.app.json` or `tsconfig.lib.json` (`src/`, specs excluded, `testing/` included) and its
  `tsconfig.spec.json` (the specs, which reference the code config). `testing/` sits with the code
  because it is an entry point that other projects' specs import, and the code config's references
  are the ones `nx sync` keeps current. The e2e project and `tools/architecture` hold only specs
  and test support, so each has one composite `tsconfig.json`. Every config writes its declarations
  and build info to the project's `out-tsc/`, which git, ESLint and Nx ignore.
- **References.** `nx sync` keeps the root `tsconfig.json` (a solution file) referencing every
  project, and each code config referencing the code configs of the projects it depends on, specs
  and `testing/` included in that graph. Specs reach other projects through those references,
  which TypeScript follows transitively. CI's `nx sync:check` fails on a stale list.
- **Typecheck.** `@nx/js/typescript` infers `typecheck` as `tsc --build --emitDeclarationOnly`
  with `dependsOn: ["^typecheck"]`: a project is checked once, and its dependents read its
  declarations instead of checking its sources again. On this machine, a full uncached run with
  one task at a time went from 26 s to 20 s
  (`nx run-many -t typecheck --parallel=1 --skip-nx-cache`).
- **Nx decides when to check, not `tsc`.** `targetDefaults` in `nx.json` make every inferred
  `typecheck` delete the project's `out-tsc/` before `tsc --build`. `tsc --build` skips a config
  whose outputs are newer than its inputs and whose direct references' declarations did not
  change, and that test passes stale code locally: a spec whose config references only its own
  code config misses a change in another project; the e2e project's references to solution
  configs list no files; a type re-exported through a dependency whose declarations stay the same
  goes unnoticed; and Nx restores cached outputs with their old timestamps. Nx's cache key covers
  the project's files and the declarations of every dependency, so it runs the task exactly when
  something changed, and `tsc` then checks the project from scratch. The cost is `tsc`'s
  incremental check inside one project. The deletion runs through `node -e`, which works in every
  shell Nx may use. CI starts without a cache, so it never had the problem.
- **The tooling.** The root project's `typecheck` runs `tsc --build tsconfig.tools.json`, a
  composite config over `tools/build/`, every `rolldown.config.ts` and `vitest.config.mts`, and the
  app manifests the rolldown configs import. The solution file references it, so typed linting
  finds the config files through it.
- **The bundles** read their compiler options from `tsconfig.app.json` (decorator metadata, the
  TUI's JSX), because an app's `tsconfig.json` is now a solution file. All three bundles are
  byte-identical to the ones built before.
- **Declarations must be nameable.** `emitDeclarationOnly` makes `tsc` write the type of every
  export; the one spec helper whose inferred return type named a type from inside
  `@eslint/core` got an explicit type.

### How SW-77 applied it

Where putting the core on Nest forced a choice the sections above leave open, or had to deviate:

- **Adapters extend their port** (4.2). typescript-eslint 8.74 added
  `no-unsafe-class-instance-assignment` to `strictTypeChecked`. It reports every value used where
  an instance of a class is expected unless that class or a subclass created it, so an adapter
  that only `implements` its abstract-class port fails wherever it is passed as the port, and so
  does an object literal. `CodexRuntime`, `SqliteGameDatabase` and `SqliteTransactionRunner`
  extend their port, and the scripted runtime of `@storywarden/core/testing` is a class too. Specs
  take `transactionRunnerOn(db)` or a `PassThroughTransactionRunner` from there instead of a
  literal runner. 4.2 lists the rules that follow for SW-78 to SW-83: ports with abstract members
  only, one port per adapter, a delegating adapter per port for a class that serves several
  (`GameSystemRegistry`, 5.3 and 5.4), and an instance, not a plain object, under every class
  token: `AppConfig` and `DatabaseOptions` are concrete classes that `loadConfig` and the options
  factory build with `new`.
- **The rule's blind spot.** The rule treats a value of a mapped type as an instance, and zod's
  inferred output types are mapped types. A zod-parsed object returned as a class, or a
  `Pick<SomeClass, ...>` passed for one, gets through without being an instance. Do not rely on
  that: build the instance.
- **Nest's options.** `NestFactory.createApplicationContext` types its options as the class
  `NestApplicationContextOptions`, so the rule rejects an options literal. `@nestjs/common` marks
  the class as public API but exports it from its index only as a type, so
  `createPlayApplication` imports it from its own module
  (`@nestjs/common/interfaces/nest-application-context-options.interface`, which the package's
  `exports` map serves) and builds an instance: `logger: false`, because the TUI and the MCP server
  own stdout; `abortOnError: false`, so a failed bootstrap rejects instead of ending the process.
  The core module specs compile their module with `Test.createTestingModule`, which takes no
  options.
- **The entry points are async.** Creating a context is, so `openStorywarden`,
  `createLiveSession`, `openSessionToolRegistry` and `createPersistentToolRegistry` return promises,
  and the facade's `dispose()`, a standalone session's `close()` and the tools' `close()` return
  one too. Closing twice is safe: Nest runs the destroy hooks again, and the database closes only
  an open connection.
- **Bootstrap order.** Nest closes nothing when a provider fails at bootstrap, and modules build
  their providers concurrently. The connection is the one resource a context holds, so `PlayModule`
  makes the database options factory inject the `AgentRuntime` as well as `AppConfig`: the
  configuration and the runtime are built, or fail, before the database opens. A failed migration
  closes the connection inside `SqliteGameDatabase.open`. Providers built after the database do no
  fallible work at bootstrap (5.7).
- **No signal handling yet.** No entry point calls `enableShutdownHooks`, so SIGTERM and SIGHUP end
  a process without closing its context, as before SW-77; under WAL that loses no committed data.
  The entry points are library functions: specs create many contexts, and process listeners per
  context would pile up there, and the TUI handles Ctrl+C itself. Signal handling goes with the
  apps' root modules in SW-84 (TUI) and SW-85 (MCP server), once each app owns its context.
- **One staged root file.** The entry points sit in `application/`, which the layer rule keeps
  away from the module files, so they create the context through `play-application.ts`, a file at
  play's root. `tools/architecture` (`layers.spec.ts`) pins it as the only root file of any
  library besides `index.ts`, the module files and their specs; SW-83 removes it (5.7).
- **Configuration.** `AppConfig` is a class, built by `loadConfig(env)`, and the token
  `ConfigModule.forRoot(env)` provides it under; the context reads the environment it is given,
  never `process.env` itself. A value a variable does not take now fails with an error that names the
  variable and its values (`readEnvChoice`, SW-59 item 3); the text for a missing API key stays.
  The MCP server process creates its context with an empty environment: its data file comes from
  its arguments, and it runs no agent.
- **The database file.** `DatabaseModule.forRootAsync({ imports, inject, useFactory })` gets the
  file from a factory. `PlayModule` takes the entry point's `dataFile` or the configured data
  directory's `codex-dm.sqlite`. Every connection now uses the WAL journal mode (SW-28), because
  the MCP server process writes to the same file as the app, and it pins `busy_timeout` at 5 s,
  which is also better-sqlite3's default, next to `foreign_keys`. `database.concurrency.spec.ts`
  holds the write lock in a worker thread, released through a shared flag: a read goes through, a
  write waits for the lock, and without the timeout it fails at once.
- **Releasing.** The facade, a standalone live session, the MCP tool server and each module example
  close their context when they close, and when their setup or a startup check fails (SW-71). The
  MCP server process closes it when Codex closes its stdin. The `AgentRuntime` holds nothing to
  release; it goes with the context (SW-55).
- **Specs.** `openAppScope(dataFile)` in `@storywarden/play/testing` builds an app scope on a
  migrated connection without a context, for specs that seed rows or read what the code under test
  wrote; `openToolRegistry` and `closeToolRegistries` track the registries a spec opens.
- **Domain bases.** `AggregateRoot` takes the aggregate's id; `VersionedAggregateRoot` takes any
  event, because TypeScript accepts its `loadFromHistory(recordedEvents)` override of the base
  method only for the base event type. Their constructors and that of `ValueObject` are public, so
  a subclass without its own parameters needs no constructor (`no-useless-constructor`). The
  entity base waits for SW-91 (1.5).
- **Bundles.** Every app loads Nest: `DatabaseModule`'s decorators run when
  `@storywarden/core/database` loads, even in module-check. The TUI and module-check keep
  `@nestjs/common`, `@nestjs/core` and `@nestjs/cqrs` external, as their `package.json` files list,
  so neither bundles a copy of Nest or rxjs; the MCP server bundles Nest and keeps only the
  optional packages Nest loads on demand external (`@nestjs/microservices`,
  `@nestjs/platform-express`, `@nestjs/websockets`, `class-transformer`, `class-validator`).
- **Test time.** The spike's estimate held: each Vitest worker now loads Nest's packages once, which
  shows as a larger import share per project, and a context per test costs little. `npm test`
  without the cache took 24.2 s for 1399 tests before and 20.7 s for 1433 tests after, on the same
  machine.

### How SW-78 applied it

Converting audit and rules, the first contexts, gave the checklist of 5.8. Where it forced a choice
the sections above leave open:

- **The types a port names.** `TurnRecord` and `StartedTurn` were inferred from the turn
  repository's row schema in `infrastructure/`. The port in `application/` returns them, and the
  layer rule now keeps `application/` out of `infrastructure/`, so the schema moved to
  `domain/turn.types.ts`. The rules repository's lookup types moved from
  `sqlite-rules-repository/types.ts` to `domain/rules-lookup.types.ts` for the same reason. The
  input types of a port's methods sit in its port file.
- **`RulesModule` imports nothing.** 4.1's example imports `AuditModule` for `RulesTools`, which
  is not a provider before SW-83 (5.7), so nothing in `RulesModule` injects an audit provider yet.
- **Consumers take providers, not modules.** The scope modules of characters, campaigns, combat and
  narrative read a field of the old `AuditModule` or `RulesModule`; they take the ports they use
  instead (`ActorsSessionModule(scope, actors, eventLog)`; with four inputs, the narrative one
  takes one deps object, `NarrativeSessionModuleDeps`; `rules: RulesRepository` in
  `ActorsCampaignModuleDeps`). `AppScope` takes the providers it reads as one object,
  `AppScopeProviders` (the database file comes in as `DatabaseOptions`), and holds `eventLog`,
  `turns`, `explanations` and `rules`; `openAppScope` builds the same object from the adapters for
  specs without a context.
- **Module specs prove the exports.** `moduleRef.get` finds a provider the module does not export
  too, so each module spec puts a small `@Injectable()` consumer of every export into the testing
  module's `providers` (5.8, step 6).
- **`RulesPackSource` became `RulesSystem`**, still an interface: nothing injects it until SW-83
  adds the port `RulesSystemSource` (5.3).
- **Spec support.** `gameDatabaseOn(connection)` joins `transactionRunnerOn` in
  `@storywarden/core/testing`, and rules gets a `testing` entry point for `SqliteRulesRepository`.
- **Transactions stay where they were.** The audit and rules adapters keep their own
  `runInTransaction` calls on the connection (section 8 keeps every boundary).

### How SW-79 applied it

Converting game-systems, with the checklist of 5.8. Where it forced a choice the sections above
leave open, or had to deviate:

- **The systems root.** `GameSystemRegistry` caches by pin alone, so it serves one systems root,
  which `GameSystemsModule.forRoot({ systemsRoot })` provides as `GameSystemsOptions` (a class
  built with `new`, like `DatabaseOptions`). As "Who computes the systems root" below says, each
  entry point passes the root its app resolved (`AppPaths.systemsRoot`) to `createPlayApplication`:
  the facade, `createLiveSession` and the MCP tool server had it already. The module-example
  harness had none, so `runModuleExamples(system, examples, systemsRoot)` takes one, and its specs
  pass `REPO_SYSTEMS_ROOT` from `@storywarden/game-systems/testing`; the harness hands the
  example's module to the campaign scope as it is, so that module may live anywhere. SW-84's
  `ModuleCheckModule` imports `GameSystemsModule.forRoot` with module-check's root.
- **One `GameSystemsModule` per context.** It is a dynamic module, so `PlayModule` builds
  `GameSystemsModule.forRoot(...)` once, imports it, and hands the same object to
  `ContextPortsModule.forRoot(gameSystems)`, which imports it for the `AdvancementProviders` alias.
  Nest identifies a dynamic module by reference, so both imports share its providers;
  `play.module.spec.ts` checks that the port resolves to the one `BuiltInAdvancementProviders`.
  The snippet of 5.4 has that shape.
- **The loader stays functions.** `loadSystemModule`, `loadPinnedSystemModule` and
  `inspectSystemModule` keep taking the provider registry as an argument, because specs check the
  unknown-provider diagnostics with registries of their own. `GameSystemRegistry` injects
  `BuiltInAdvancementProviders` and passes its registry. The registry is the runtime's one way to
  load a module (`installed()` discovers, `get(pin)` and `list()` load), so the loader functions
  left the public API for `@storywarden/game-systems/testing`, next to `builtInAdvancementProviders`
  and `createGameSystemRegistry()` for specs without a context.
- **Each module loads once per process.** `get(pin)` validates, loads and caches by `id@version`,
  and caches no failure. It refuses a folder that escapes the systems root, as runtime boot always
  did, and a folder whose manifest names another id or version (`SystemModulePinMismatchError`),
  as the MCP tool server's check of a module handed to it did. The facade's system listing, its
  check in `createCampaign`, onboarding, session opening, the live session's resources (also when
  a policy activation reloads them) and the MCP tool server all use it, which settles SW-56's
  leftover about loading every module on each call. `list()` leaves out the folders `get` refuses
  for those two reasons, so one such folder cannot break the system list or the check in
  `createCampaign`; before, such a folder listed but could not be played. Any other failure, such
  as a module that fails validation, still fails the list, as before.
- **The MCP tool server.** It loaded the pinned module before creating its context, to build the
  default advancement lookup, and handed both to `createPersistentToolRegistry` (the options
  `system` and `advancementProviders`). Now the context's registry loads it, and
  `defaultAdvancementLookup: true` asks for the default lookup of the module's provider; the two
  options went, and so did their specs. A missing module now fails after the campaign and session
  checks, with the same error. The live session options and the facade lost their
  `advancementProviders` too: the app scope reads the registry from the context
  (`AppScope.advancementProviders`), and no caller passed another one.
- **The authoring checker reads modules through a port.** game-systems joins
  `LIBRARIES_WITH_PORTS` (5.8, step 8): it has no repositories, but its checker in `application/`
  called discovery, inspection and a path helper of `infrastructure/`. They sit behind
  `ModuleInspector` (`application/ports/module-inspector.port.ts`: `discover`, `inspect`,
  `resolveExamplesDir`, with the types `InstalledModuleFolder` and `SystemModuleInspection`), which
  `FileSystemModuleInspector` implements and `GameSystemsModule` binds and exports for SW-84's
  `ModuleCheckModule`. `checkSystemModuleRoot` and `checkInstalledModules` take `ModuleCheckDeps`,
  the inspector and the provider registry, without a default; module-check runs without an
  application context until SW-84, so its `main` builds `FileSystemModuleInspector` and
  `BuiltInAdvancementProviders` itself, and specs take `builtInModuleCheck` from game-systems'
  `testing/`. The output of `npm run module:check` is unchanged.

### How SW-80 applied it

Converting characters, the largest context, with the checklist of 5.8. Where it forced a choice the
sections above leave open, or had to deviate:

- **One module.** `CharactersModule` provides the seven repository ports, bound to their SQLite
  adapters, three file ports (below), and the services and rule classes that `ActorsModule`,
  `ActorsCampaignModule` and `ActorsSessionModule` built; those three files are gone. It imports
  `AuditModule` (the reconciliation recorder appends to the event log) and `RulesModule` (encounter
  blueprints come from the compendium), and exports the services other libraries use and the
  character, effect and resource repository ports. The rule classes of SW-66 are injectable
  providers; `OwnedCollectionLegality`, `CompendiumBlueprints` and `AdvancementGrantedPowers` stay
  inside the module.
- **The caller's lookups travel with the campaign, for now.** Besides the campaign and its pin, a
  campaign scope held three values its caller supplies and no module holds: the advancement
  lookup, the legality lookup for owned items and powers, and the draft agent's character
  suggestion. A singleton cannot hold them. The suggestion is an input of
  `CharacterCreationService.startDraft`, the one call that uses it. The two lookups ride in
  `CharactersCampaignContext`, a characters type that extends `CampaignContext` (and
  `CharactersSessionContext`, which extends `SessionContext` as well), with both keys required.
  `CampaignScope.campaignContext` builds the value once, and `SessionScope.sessionContext()` adds
  the session and the turn current at the call. These two types are **transitional** and break the
  rule of 5.2: in production the advancement lookup is always the default lookup of the pinned
  module's provider, and no production caller sets the legality lookup; only specs inject other
  ones, through the entry points' options. SW-83 replaces both types with a port bound in
  `ContextPortsModule` (for example `CharacterRulesLookups.get(pin)`, served by a game-systems
  adapter that returns the provider's default lookup), which specs override through the binding.
  Doing it here would have changed the options and the errors of every runtime entry point. No
  other library adds such a type.
- **Services take the context.** A method that read the campaign, its pinned module or the session
  takes the context first: `characterScope.require(campaign, id)`,
  `resourceStateService.spendResource(campaign, input)`, `reconciliationRecorder.record(session,
input)`, whose event carries `session.turn`. A method that reads neither keeps its signature
  (`effectStateService.removeEffect`, `ownedRuntimeCollections.grantItem`). Definitions come from
  `CharactersSystemSource.get(campaign.system)` at the call, so what the hand-built module decided
  at construction is decided per call: `AdvancementDerivedStateService` always exists and
  `isEnabled(campaign)` says whether the pinned module compiles advancement, and a recovery that
  names an unknown resource or effect is refused when it is applied, not when the campaign scope is
  built. `GameSystemRegistry` validates every module on load, so neither difference reaches the
  runtime.
- **File reads behind ports, once per pin.** characters joins `LIBRARIES_WITH_PORTS` (5.8, step 8).
  Its services read the pinned module's character schema and creation config, and the YAML sheets:
  templates and campaign sheets. They sit behind `CharacterSchemas`, `CharacterCreationConfigs` and
  `CharacterSheetFiles` in `application/ports/`. `FileSystemCharacterSchemas` and
  `FileSystemCharacterCreationConfigs` read a pin's file on its first use and keep the result, as
  `GameSystemRegistry` keeps modules; a campaign scope read both each time it was built.
  `FileSystemCharacterSheetFiles` takes the data directory from `DatabaseOptions`, as the app scope
  does. Importing, exporting and reloading a sheet reads and writes the same files in the same
  order. The creation config schema moved to `domain/character-creation.types.ts`.
- **Ports.** `characters.ports.ts` lost `ActorsSystem`, now `CharactersSystem` in
  `characters-system-source.port.ts`, and `CombatantRemoval`, now an abstract class in
  `combatant-removal.port.ts` that combat's `CombatantRemover` extends. It keeps the contracts no
  provider is injected as: the advancement provider contract, the system shape the advancement
  checks read, and the legality lookup. The optional `EncounterEntitySeeder` became a port too.
  Nothing binds it, as nothing passed one before, so `EntityInstantiationService` injects it with
  `@Optional()` and an explicit `@Inject`: an optional parameter's type is a union with `undefined`,
  which the decorator metadata cannot name.
- **Bindings.** `ContextPortsModule` binds `CharactersSystemSource` to game-systems' delegating
  adapter `RegistryCharactersSystemSource`, and `CombatantRemoval` to a stopgap factory:
  `new CadenceModule(database.connection).combatantRemover`, the remover the app scope's combat
  module builds. The snippet in 5.4 names classes combat gets in SW-81, which replaces the factory
  with `useExisting: CombatantRemover`.
- **Injectables take their dependencies one by one.** A deps object above three parameters (see
  "Constructors" in `classes-and-modules.md`) cannot be injected, so an `@Injectable()` takes each
  dependency positionally, typed as its class or port. `CharacterService` takes eight and hands them
  to its collaborators as one `CharacterServiceDeps`. `AdvancementDerivedStateService` lost its
  clock option; its specs fake `Date` instead.
- **Scopes.** `AppScope` reads the providers into `characters` (`CharacterProviders`), and
  `openAppScope` builds them with `createCharacterProviders` from `@storywarden/characters/testing`.
  The scope modules of combat, checks and narrative take the providers they use and bind the
  campaign in one-expression arrows
  (`expireEffects: (input) => characterEffectExpiry.expireEffects(campaign, input)`), so their
  services keep their signatures until SW-81 and SW-82.
- **Tools.** The seven character tool classes take `session: () => CharactersSessionContext` (or
  `SessionContext`) instead of the session id, `getEventMetadata` and the campaign id, and
  `ToolsModule` passes `SessionScope.sessionContext`: each call reads the turn current at that
  moment, as before.
- **Module examples.** `runModuleExamples(pin, examples, systemsRoot)` takes the pin instead of a
  loaded module, and each example's runtime reads the module from its context's registry, so every
  service plays the module installed under `systemsRoot`, and a pin without one fails. The specs
  pass pins of the repository's `systems/` with `REPO_SYSTEMS_ROOT`.
- **Specs.** A service's spec builds its collaborators for real on an in-memory database, with
  `StaticCharactersSystemSource`, `charactersSystem`, `StaticAdvancementProviders`,
  `charactersCampaign` and `charactersSession` from characters' `testing/`, and replaces one method
  with `vi.spyOn` where it needs a fake: `no-unsafe-class-instance-assignment` rejects a literal
  where a class is expected. `CharactersModule` has two module specs: `characters.module.spec.ts`
  on those fakes, and `bundled-systems/characters/characters.module.spec.ts` in game-systems on
  real modules.

### How SW-81 applied it

Converting combat and checks, with the checklist of 5.8. Where it forced a choice the sections
above leave open, or had to deviate:

- **Two modules.** `CombatModule` binds `CombatStateRepository` and `ProgressionRepository` (ports
  in `application/ports/`) to their SQLite adapters and provides `CombatProjector`,
  `CombatService` and `CombatantRemover`; it imports `AuditModule` and `CharactersModule` and
  exports the service and the remover. `ChecksModule` provides `CheckLookup` and `ChecksService`,
  imports `CharactersModule` and exports the service. `CadenceModule`, `CadenceSessionModule` and
  `ResolutionCampaignModule` are gone. The issue listed the eight table classes of the combat state
  adapter and the command handlers, committer and side effects of the combat service as providers
  too; they stay private collaborators that their main class builds (the split-class rule of 3.1,
  as in SW-78 and SW-80). The dice are a pure domain function and `DiceTools` takes no service, so
  checks has no dice provider.
- **The records a port names.** The combat state records and the row schemas they are inferred
  from moved from the table files to `domain/combat-state.types.ts`; `AppendBatchInput` sits in
  the progression port's file.
- **Services take the session or the campaign.** `combatService.getCombatState(session)` and
  `combatService.execute(session, command)` read the pinned module's cadence definitions once per
  call through `CombatSystemSource` (empty definitions when it has none, as before) and hand the
  command handlers and the projector a `CombatCall`, the session and those definitions: an input
  of the call, not a context type (5.2). The commit refuses a mutation without `session.turn` with
  the same error, at the same point inside the transaction, and the records and the
  `progression_committed` event carry that turn. The side effects pass the session to characters'
  effect expiry and recovery and list its campaign's characters, as the arrows of the deleted
  session module did. `checksService.resolveCheck(campaign, input)` and its siblings go through
  `CheckLookup`, which reads the profiles of `campaign.system` through `ChecksSystemSource` and the
  subjects through `RuntimeSubjectSheets.find(campaign, subject)` at each call. It finds a profile
  with `find` instead of the map the campaign module built once: loading rejects duplicate profile
  ids, so the result is the same.
- **Bindings.** `ContextPortsModule` binds `CombatSystemSource` and `ChecksSystemSource` to the new
  `RegistryCombatSystemSource` and `RegistryChecksSystemSource`, and `CombatantRemoval` with
  `useExisting: CombatantRemover`, importing `CombatModule`; a static module is one instance
  however often it is imported, so the alias hands characters the remover `PlayModule`'s
  `CombatModule` provides, which `play.module.spec.ts` checks.
- **Scopes.** `AppScope` reads `combatService` and `checksService` from the context, and
  `openAppScope` builds them with `new` (`CombatProjector` and `CheckLookup` come from the testing
  entry points). The campaign scope lost `resolution`, the session scope `cadence`. The GM context
  packet reads the combat state with the live session's campaign and session id, and a module
  example's runtime gained its `session` and no longer builds a session scope just for the combat
  service.
- **Tools.** `CombatTools` takes `(session, combatService)` and `ChecksTools`
  `(session, checksService, eventLog)`, as 5.7 says. `SessionScope.sessionContext()` now returns
  the session with `turn` as a getter over `getEventMetadata`, read at each access as
  `getEventMetadata` was before SW-80. So a tool that ignores the turn never reads the turn context
  file, and a mutation reads it where it appends, inside its transaction: with a corrupt file,
  `get_cadence_state` and `list_characters` still answer and `resolve_check` and `end_combat` still
  report their own errors (`persistent-tool-registry.corrupt-turn-context.spec.ts`). SW-80 had
  built the turn into the value when the session was built, so on its tree a corrupt file failed
  every character tool, `list_characters` included; the getter brings back the behaviour from
  before SW-80. The commit reads `session.turn` once.
- **Names.** `Cadence` became `Combat` in every identifier. A `Resolution` prefix became `Check`
  or `Checks` (`CheckProfile`, `CheckResult`, `CheckLookup`, `ChecksService`, `ChecksTools`); the
  request and result types of each kind keep "resolution" as a plain noun
  (`CheckResolutionRequest`, `AttackResolutionResult`). Error texts, tool names, event kinds, the
  `cadence` JSON property and the module format keys keep their names (3.2).
- **Specs.** Each library has its module spec. A service's spec builds its collaborators for real
  and spies on characters' effect expiry and recovery (`seedCombatService`), or on
  `RuntimeSubjectSheets.find` (`createCheckLookup`, `createChecksService`), so the specs keep their
  hand-written subject sheets. The testing entry points add `StaticCombatSystemSource`,
  `createCombatDefinitions`, `combatPin`, `CombatPortsModule.forSpec`, `StaticChecksSystemSource`,
  `checksPin`, `checksCampaign` and `ChecksPortsModule.forSpec`.

### How SW-82 applied it

Converting campaigns, then narrative, with the checklist of 5.8. Where it forced a choice the
sections above leave open, or had to deviate:

- **Two modules.** `CampaignsModule` provides the five repository ports, bound to their SQLite
  adapters, the file port `CampaignPolicyFiles`, and `PolicyService`, `StudioService` and
  `CheckpointService`; `CampaignModule`, `CampaignSessionModule` and `CampaignStudioModule` are
  gone. It imports `AuditModule` (policy changes and checkpoints are events) and `CharactersModule`
  (a checkpoint holds the party, as `CharacterScope` lists it). `NarrativeModule` provides the five
  narrative repository ports, `NarrativeRefResolver`, `NarrativeStateService`,
  `NarrativeContextService` and `NarrativeInfluenceService`; it imports `AuditModule`,
  `CampaignsModule` and `CharactersModule`, because a ref resolves against the campaign and its
  characters. Both export their repository ports and services.
- **Row types in `domain/`.** The ports return the rows, so the row schemas left their SQLite files
  and folders for `domain/<concept>.types.ts` (`campaign.types.ts`, `session.types.ts`,
  `relationship-state.types.ts`, …), as SW-78 did for turns. `SqliteCheckpointService` became
  `SqliteCheckpointRepository`, behind the port `CheckpointRepository`, and the name
  `CheckpointService` went to the service that saves a checkpoint of a session.
- **Services take the context.** `NarrativeStateService`, its collaborators, the ref resolver and
  `NarrativeContextService` take a `CampaignContext`; `NarrativeInfluenceService` a
  `SessionContext`, whose session its events go to. `persist` keeps its explicit turn metadata,
  because startup drains influences of earlier turns, which carry their own. `PolicyService` takes
  the campaign to show and diff, and the session to write and activate a version, whose
  `policy_change` events still carry no turn metadata. No provider's constructor takes a campaign
  or session id.
- **One kind catalog per pin.** The campaign scope built the narrative kind catalog once per
  campaign, compiling the module's detail schemas. `NarrativeStateService` builds
  `NarrativeKindCatalogs`, which builds a pin's catalog on first use from
  `NarrativeSystemSource.get(pin)` and keeps it, as `GameSystemRegistry` keeps the module.
  `ContextPortsModule` binds the port to game-systems' `RegistryNarrativeSystemSource`.
- **Policy files behind a port.** campaigns joins `LIBRARIES_WITH_PORTS`, so `PolicyService` reads
  and writes the policy files through `CampaignPolicyFiles`. `FileSystemCampaignPolicyFiles` takes
  the data directory from `DatabaseOptions`, as characters' sheet files do, and checks the campaign
  id (`buildCampaignDir`) at each read and write. Before, the session scope checked it when it was
  built. The live session still checks it when it ensures the campaign, and the MCP tool server,
  which never touches the policy, now checks it when it launches, before it opens anything.
  narrative joins the list too: it had no file reads left in `application/`.
- **The studio's inputs are call inputs.** A singleton cannot hold the draft agent or the campaign
  a draft joins, and only `generateCampaign` uses them, so they are inputs of that call (5.2):
  `generateDraft` and `promoteToCampaignId`. `StudioService` promotes through `CanonRepository`,
  synchronously, as the studio module's promoter did; `createLocalStudio` in play binds both
  inputs, so its callers and specs are unchanged. The studio spec's two failed promotions became a
  failing insert (a canon entry for a campaign that does not exist) and a throwing `promote`.
- **Checkpoint saving in campaigns** (2.2). `saveSessionCheckpoint` became
  `CheckpointService.save(session, label)`, synchronous, with the same errors and events, and its
  spec moved along. `SceneTools` calls it for `save_checkpoint` and the live session for its
  command, so `saveCheckpoint` is no longer an input of the session scope or of `ToolsModule`
  (5.5). `buildCheckpointSnapshot` takes the party instead of a repository to list it from.
- **Tools.** `SceneTools`, `NarrativeStateTools` and `NarrativeInfluenceTools` take
  `session: () => SessionContext` instead of the session id and `getEventMetadata`. `ToolsScope`
  lost `getEventMetadata` and `saveCheckpoint`; it keeps the session id for the rules and checks
  tools. The tools rely on the turn getter of `SessionScope.sessionContext()` (see "How SW-81
  applied it"): a scene or narrative tool reads the turn only where it appended with the turn
  metadata before, so with a corrupt turn context file `get_scene_state`, `save_checkpoint` and
  `list_narrative_state` still answer (`persistent-tool-registry.corrupt-turn-context.spec.ts`).
  The registration order and the `tools/list` snapshot are unchanged.
- **Scopes.** `AppScope` reads the providers of both modules into `campaign` (`CampaignProviders`)
  and `narrative` (`NarrativeProviders`), the field names of the old app-scope modules, so their
  callers keep `appScope.campaign.sessions`; `openAppScope` builds them with
  `createCampaignProviders` and `createNarrativeProviders`. `CampaignScope` lost `narrative`, and
  `SessionScope` lost `narrative` and `campaign`. With SW-81, no scope builds a module any more:
  `AppScope` only reads the providers of the application context.
- **Specs.** Each module spec binds the characters ports with `CharactersPortsModule.forSpec`,
  because both modules import `CharactersModule`; narrative adds `NarrativePortsModule.forSpec`
  with a `StaticNarrativeSystemSource`, which serves one module for every pin. The narrative context
  service's spec builds SQLite repositories and replaces their listings with `vi.spyOn`.
- **Retired refs stay out of scope.** Registering a retired narrative ref again still makes it
  active; the owner's decision that it is an error goes to SW-93 with the other lifecycle rules.

### How SW-83 applied it

Converting play, with the checklist of 5.8, in two pull requests: the first replaces SW-80's
transitional context types with a port, the second makes play a Nest module. Where it forced a
choice the sections above leave open, or had to deviate:

- **The rules lookups are a port.** `CharactersCampaignContext` and `CharactersSessionContext` are
  gone, and no library extends a context type (5.2). characters owns `CharacterRulesLookups`
  (`application/ports/character-rules-lookups.port.ts`), with one method per lookup,
  `advancementDerivedStateLookup(pin)` and `ownedRuntimeCollectionsLookup(pin)`, so a service asks
  only for the lookup it uses. game-systems serves it with `RegistryCharacterRulesLookups`: the
  default lookup of the built-in provider the pinned module names, and no legality rules, which no
  module expresses. `ContextPortsModule` binds it, `OwnedCollectionLegality` and `CharacterService`
  inject it, and `rebuildCharacterDerivedStateIfStale` takes it as an input and asks it for the
  lookup only when a character needs a rebuild. The error texts stay.
- **Specs replace the binding.** The entry points' options `advancementDerivedStateLookup`,
  `ownedRuntimeCollectionsLookup` and the tool server's `defaultAdvancementLookup` became one option,
  `characterRulesLookups`, which `PlayModule.forRoot` hands to `ContextPortsModule.forRoot` in place
  of the registry's adapter, as `agentRuntime` replaces the configured runtime. Specs pass
  `StaticCharacterRulesLookups` from characters' `testing/`, which serves the lookups it is given
  for every pin; `CharactersPortsModule.forSpec` and `createCharacterProviders` take it as
  `rulesLookups`.
- **One behaviour change.** The facade and the MCP server process always played with the default
  lookup of the pinned module's provider; `createLiveSession` and `createPersistentToolRegistry`
  without an injected lookup refused a module that compiles advancement. Now every entry point plays
  with the bound lookups, so those two refuse such a module only when its provider has no default
  lookup (no built-in provider), still with `advancementDerivedStateLookup is required when …`; the
  specs of that check bind lookups without one. The golden session and the MCP stdio spec passed the
  default lookup by hand and no longer do.
- **Tools are providers.** Each tool class is an `@Injectable()` provider of its context's module,
  exported from it, and injects its collaborators one by one, typed as their classes or ports. A
  `@Tool` method takes `(input, session)`; `invoke(rawInput, session)` hands the method the session
  of the call, and `isAvailable` is a predicate over the registry's options
  (`ToolRegistryOptions`, `{ turnContextAvailable }`). `createToolRegistry(tools, options)` builds
  a registry that knows no session (`execute(name, input, session)`), and `forSession(session)`
  binds its tools to one session with the `invoke(rawInput)` contract of before (6.3): the live
  session's `AgentToolAccess.tools` and the MCP server serve that. The owned item and power tools
  call `CharacterService.refreshCharacterProjection` with the trigger
  `runtime_collection_mutated` themselves; the refresh reason their adapter dependency took existed
  only for spec fakes.
- **`ToolRegistries` instead of `ToolsModule`.** `TOOL_PROVIDERS`
  (`application/tool-server/tool-providers.ts`) fixes the order (6.2), and `PlayModule` provides
  `ToolRegistries` with a factory whose `inject` is that list, so a tool class no module provides
  fails the bootstrap instead of the first call. `create({ turnContextAvailable })` builds the
  registry; the live session asks with a turn context, the MCP tool server only when its arguments
  name a turn context file. `tools.module.spec.ts` became `tool-providers.spec.ts` with its
  assertions, on the registry of an application context.
- **The turn stays lazy** (5.5). `application/play-contexts.ts` builds the session value with
  `turn` as a getter over the turn of the GM turn in progress (the live session) or the turn
  context file (the MCP tool server), as `SessionScope.sessionContext()` did, so
  `persistent-tool-registry.corrupt-turn-context.spec.ts` passes unchanged.
- **The rules tools read the pack from the session.** rules owns the port `RulesSystemSource`,
  which game-systems' `RegistryRulesSystemSource` serves and `ContextPortsModule` binds (5.4); the
  pack id is `rulesPackIdOf(systems.get(session.system))`. `RulesModule` imports `AuditModule` for
  the lookup event. `CharactersModule` imports `RulesModule`, so every module spec that compiles
  characters must bind the port, and a library below rules may not import rules' `testing/`:
  `CharactersPortsModule.forSpec` binds it too, by default to `StaticRulesSystemSource`.
- **Play's providers.** `PlayModule` provides `StorywardenService` (the facade's operations),
  `LiveSessions` with `LiveSessionSetups`, `LiveNarrations` and `SessionHandles`, `SessionAudits`,
  `SessionStartup`, `CharacterHandles`, `LocalStudios`, `ToolRegistries` and
  `PersistentToolRegistries`. The helpers they wire (the GM turn, the lifecycle narration, the
  context builders) stay functions with one deps object, filled from the provider's injected
  collaborators. The live session injects the context's `AgentRuntime`, so it no longer travels
  in the options. `AppScope`, `CampaignScope`, `SessionScope` and `application/scopes/` are gone.
- **Ports for play's file reads.** `PromptBundles` and `TurnContextFiles`
  (`application/ports/`), bound to `FileSystemPromptBundles` and `FileSystemTurnContextFiles`,
  keep `application/` out of `infrastructure/`, so `LIBRARIES_WITH_PORTS` is gone (1.6). A new
  campaign's default policy file goes through campaigns' `CampaignPolicyFiles` port, which
  `CampaignsModule` now exports and which gained `ensureDefault`; campaigns no longer exports
  `ensureCampaignPolicyFile`.
- **Entry files** (5.7). The functions that create a context sit at play's root as
  `<name>.entry.ts`: `play-application.entry.ts` (`createPlayApplication`), `storywarden.entry.ts`,
  `live-session.entry.ts` and `tool-server.entry.ts`. `.entry.ts` joined the suffix list (3.1),
  the root-file pattern of the layer rule names it, so no layer imports an entry file and
  `PlayModule` wires play's providers without a cycle, and `tools/architecture` pins the four files
  instead of the staged `play-application.ts`; SW-84 and SW-85 empty the list. The module example
  harness may not import an entry file, and no entry file may import the spec-only harness, so
  `runModuleExamples(pin, examples, openContext)` takes the factory of each example's context from
  its spec (`inMemoryPlayContexts(systemsRoot)` in play's `testing/`).
- **The MCP server entry stays an option.** The live session still takes `mcpServerEntry` from
  `AppPaths`; the app's paths become a provider when SW-84 gives the TUI its root module (section
  14, "Build and run").
- **SW-56's leftovers.** `openSessionForCampaign` only handed on to `openCampaignSession`, so it
  is gone and the resume path and the onboarding handle call `openCampaignSession` in
  `session-opening.ts`. `createCampaign` checks the system, which loads the module, before it
  writes anything; it writes the campaign row and the policy file in one transaction, so the row
  rolls back when the file cannot be written; and building the onboarding handle afterwards reads
  and writes nothing (the resume path checks the installed module itself). No failure can leave a
  campaign behind that a retry would create again (`storywarden.entry.spec.ts`).
- **Specs.** `openAppScope` became `openPlayStorage` in play's `testing/`, a plain object of the
  context libraries' providers on a connection of its own. The scope specs' behaviours moved to
  `play.module.spec.ts` (the one connection, the rollback, closing twice),
  `tool-registries.spec.ts` (the checkpoint and time tools of a session) and
  `campaign-characters.spec.ts` (a campaign without a session writes and indexes nothing). The
  standalone-session and lifecycle specs record each context the entry points create through a
  mock of `play-application.entry.ts`. Across the workspace `it` went from 1088 to 1096 and
  `expect` from 2616 to 2644.

### How SW-84 applied it

Putting the TUI and module-check on application contexts of their own. Where it forced a choice
the sections above leave open, or had to deviate:

- **The TUI's root module.** `TuiModule.forRoot(env, paths)` (`apps/tui/src/tui.module.ts`)
  imports `PlayModule.forRoot` with the environment the TUI reads and the `AppPaths` that
  `main.tsx` resolves from its bundle. `main` creates the context with
  `NestFactory.createApplicationContext` (`logger: false`, `abortOnError: false`, as play's entry
  files do), takes the facade from it with `app.get(StorywardenService).open()`, renders the ink
  app over it, and closes the context in a `finally` block and on the forced exit. The TUI still
  imports only play and shared, besides Nest's packages.
- **The facade owns no context.** `Storywarden` lost `dispose()`, and the TUI controller lost the
  `dispose` that only forwarded it; `App` never called it (SW-56). `StorywardenService.open` takes
  only what specs inject (`generateCharacterSuggestion`): the paths, the agent runtime and the rules
  lookups are the context's. `openStorywarden` left the public API: `storywarden.entry.ts` became
  `openStorywarden` in play's `testing/`, which creates a context of `PlayModule` for specs and
  closes it with `dispose()`, and `storywarden.entry.spec.ts` became
  `application/storywarden/storywarden.service.spec.ts`. Its two specs of the entry's own context
  handling (closing on a failed build, disposing twice) went with the entry; `tui.module.spec.ts`
  checks that closing the TUI's context closes the connection the facade reads, and that closing
  twice is safe.
- **The app's paths are providers.** `PlayModule.forRoot` takes `mcpServerEntry` next to
  `systemsRoot` and provides it as `McpServerEntry` (`application/tool-server/mcp-server-entry.ts`),
  a class built with `new` (4.2). `GameSystemsModule` exports `GameSystemsOptions`, the systems root
  it was configured with. `LiveSessionSetups` injects both for the MCP server launch, so
  `LiveSessionSetupOptions`, the facade and `LiveSessions.open` no longer carry the paths, and
  `LiveSessions.open` lost the environment it never read. `createLiveSession` still takes
  `AppPaths` and hands them to `PlayModule.forRoot`.
- **The MCP server entry is optional.** The MCP server process's own context launches no MCP
  server, so `mcpServerEntry` is optional and `LiveSessionSetups` injects `McpServerEntry` with
  `@Optional()`. Without it a live session offers the GM only the in-process tools, which
  `AgentToolAccess` already allows and the Codex adapter refuses with its own error. The TUI and
  `createLiveSession` always pass it, and `tui.module.spec.ts` checks the TUI's.
- **Signals** (deferred here by SW-77). The TUI calls
  `enableShutdownHooks(['SIGTERM', 'SIGHUP', 'SIGINT'])`. Ink reads the terminal in raw mode, so
  Ctrl+C stays a key press that the App handles. On a signal, Nest closes the context, removes its
  listeners and raises the signal again. Ink's `signal-exit` listener acts only when it is the
  signal's last listener, so it restores the terminal on that second delivery, and the process ends
  with the signal (exit code 143 for SIGTERM, 129 for SIGHUP). In a tmux pseudo-terminal, Ctrl+C
  exits with 0 and the forced exit with 130; every signal leaves no process behind, and an idle
  TUI leaves no WAL file, so its connection closed.
- **module-check.** `ModuleCheckModule.forRoot({ systemsRoot })` imports
  `GameSystemsModule.forRoot` and provides `ModuleCheckRunner`, which injects
  `GameSystemsOptions`, `ModuleInspector` and `BuiltInAdvancementProviders` and runs
  `checkInstalledModules`. It does not import `ConfigModule`, as 4.1 said it would: nothing in it
  reads the configuration, and the import would only make the CLI read an environment. `main`
  parses its arguments with `parseArgs` (strict, with positionals) before it creates the context:
  the first positional is the target, one after `--` counts, and without one every module is
  checked, as before. The output and the exit codes are unchanged for every target. module-check
  takes no option, and now refuses one wherever it stands, as `module_target_invalid` with exit
  code 1 and its own message (`Unknown option '--foo'. module-check takes one optional argument,
<system-id>[@<version>].`). Before, a lone `--foo` failed with `moduleId must be a single safe
path segment`, and an option after a target was ignored: `reference-adventure@0.1.0 --foo`
  checked the module and exited with 0. `parseArgs`'s own strict message is not used, because it
  suggests passing the option after `--`, which no module id can match.
  module-check registers no signal listener: the check runs synchronously and the context holds no
  resource. `FileSystemModuleInspector` left game-systems' public API, because module-check takes
  the inspector from the context.
- **Entry files.** `storywarden.entry.ts` is gone, and SW-85 removed `tool-server.entry.ts`.
  `live-session.entry.ts` and `play-application.entry.ts` serve only specs; SW-103 moves them into
  play's `testing/`, which empties the list.
- **No `.env`** (SW-56): unchanged, as the owner decided. `npm run dev` without a `.env` file still
  fails with `ENOENT … .env` before the TTY check. The TTY message now names `PlayModule`'s
  `StorywardenService` instead of `openStorywarden`, which is no longer public.

### How SW-85 applied it

Serving the GM's tools from the MCP server app (sections 5.6 and 6.3). Where it forced a choice the
sections above leave open:

- **The app is the composition root.** `McpServerModule.forSession(args)`
  (`apps/mcp-server/src/mcp-server.module.ts`) imports `PlayModule.forRoot` on the arguments' data
  file and systems root, with an empty environment, and `CampaignsModule`, whose repositories the
  session checks read. It provides `McpServerArgs` (the arguments, an instance under a class token),
  `SessionTools` and `StdioServer`. `PlayModule` exports what the app injects: its
  `GameSystemsModule.forRoot` (re-exported, so the registry stays the instance the context ports
  use), `ToolRegistries`, `SessionStartup` and `TurnContextFiles`; play's index exports them with
  `PlayModule`, `campaignContextOf` and `sessionContextOf`. `tool-server.entry.ts`,
  `openSessionToolRegistry`, `createPersistentToolRegistry` and `PersistentToolRegistries` are gone;
  the launch and `parseMcpServerArgs` stay in play (2.2).
- **Two providers.** The wrapper of 6.3 is `StdioServer`: it registers each tool of the session's
  registry in order with its zod schemas, wraps each result, connects `StdioServerTransport`, and
  closes the SDK server in `onModuleDestroy`. The root module's destroy hooks run first, so no call
  reaches a closed database. The session part of the old persistent registry is
  `SessionTools.open()`: the campaign, pin and session checks, the advancement lookup check, the
  startup step, and the session value whose turn is read from the turn context file at each access
  (5.5). Both do their fallible work after bootstrap (5.7): `startMcpServer` (`server.ts`) creates
  the context with `createMcpServer`, which checks the ids that name folders before anything opens,
  calls `serve()`, and closes the context before rethrowing when the session cannot be served.
- **Logging.** The context's logger is `StderrLogger`, Nest's `ConsoleLogger` with every level on
  stderr, at `fatal`, `error` and `warn` and without colours. A normal start prints only the line it
  printed before; a failed bootstrap now prints Nest's error with its stack before the message.
- **Signals** (from SW-77). `main.ts` calls `enableShutdownHooks(['SIGTERM', 'SIGHUP', 'SIGINT'])`
  next to the stdin close, once the server serves; Nest 12 shares one shutdown between a signal and
  an explicit `close()`, then re-raises the signal. `apps/mcp-server-e2e/src/shutdown.spec.ts`
  starts the built server and checks, for stdin, SIGTERM, SIGHUP and SIGINT, that the database's
  `-wal` file is gone once the process ended: SQLite deletes it when the last connection closes,
  and a process that ends without closing leaves it behind, as the server on `main` did on each of
  these signals.
- **Specs.** `persistent-tool-registry.*.spec.ts` became `session-tools.*.spec.ts` next to
  `SessionTools`, except the lifecycle and path specs, which test `server.ts`
  (`server.lifecycle.spec.ts`, `server.paths.spec.ts`). The helpers moved to
  `apps/mcp-server/src/testing/`: `openToolRegistry` (a context from `createMcpServer`, without
  stdio), `openMcpProcessRegistry` and `session-fixture.ts`. `McpServerModule.forSession` takes
  `characterRulesLookups` as an option that only specs pass, as `PlayModule.forRoot` does.
  `server.spec.ts` mocks only the MCP SDK, no longer play's registry by file path, and starts the
  server on a seeded database. `audit-and-explain-turn.spec.ts` calls the tools in process through
  the scripted runtime's `callTool` (6.3). The runtime-state spec in play no longer opens the MCP
  process's registry: it checks that the launch names the temporary module's systems root, and the
  app's advancement spec checks that the server serves that module's compendium.
  `mcp-server.module.spec.ts` creates the app's root module (4.3), and `play.module.spec.ts` proves
  play's exports with a consumer provider. Across the workspace `it` went from 1308 to 1314 and
  `expect` from 2654 to 2673.
- **One error text changed.** The advancement lookup check names its consumer `the MCP server`
  instead of `createPersistentToolRegistry`, a function that no longer exists.
- **Unchanged.** The `tools/list` snapshot, the built server's raw `tools/list` replies with and
  without a turn context (byte for byte against `main`'s build), the tool order (57 and 56), the
  corrupt turn context spec's assertions, the arguments and the launch.
- **Startup.** From spawn to the first `tools/list` reply, with Codex's opening (spike, section 5),
  20 runs after 2 warm-ups, `main`'s build and this one interleaved twice at a load average of
  about 4: `main` 248 and 299 ms median (237 ms minimum), this build 238 and 243 ms median (232 ms
  minimum). The spike estimated about 250 ms; the app's root module adds nothing measurable.

### How SW-86 applied it

The Drizzle foundation, with audit as the pilot. Where it forced a choice the sections above leave
open, or had to deviate:

- **Versions.** `drizzle-orm` and `drizzle-kit` `1.0.0-rc.6` and `@types/better-sqlite3` `9.6.0`,
  pinned exactly; the TUI and module-check list `drizzle-orm` among their external packages, and
  the MCP server bundles it (its bundle grew from 2.9 to 3.2 MB; on a loaded machine its start to
  the first `tools/list` stayed within the noise of main's, about 340 ms for both). `GameDb` is better-sqlite3's `Database`, an interface that
  extends it rather than a type alias: the typings keep `Database` in a namespace they do not
  export, so another project's declarations could not name an alias of it.
- **No `@nestjs/drizzle` and no `DrizzleModule`.** `@nestjs/drizzle` injects with a string token,
  which 4.1 rules out, and would own a connection of its own. `DatabaseModule` provides the second
  token 4.1 announces, the abstract class `DrizzleDatabase` (`db: DrizzleDb`), as
  `SqliteDrizzleDatabase`: `drizzle({ client })` on the connection of `GameDatabase`, which still
  opens it with its pragmas, migrates it and closes it with the context.
- **Transactions.** `DrizzleTransactionRunner` replaces `SqliteTransactionRunner`; it runs the work
  through `runInTransaction` on the Drizzle client's connection, which is section 8's
  `db.$client.transaction(…)()`, and rolls back work that returns a promise. `runInTransaction`
  takes the connection or the Drizzle client, so a converted adapter keeps its
  `runInTransaction(this.db, …)` lines. The specs pin nesting across Drizzle and raw SQL in both
  directions.
- **Migrations.** `0001_baseline.sql` moved verbatim into drizzle-kit's folder format as
  `migrations/20261128124509_baseline/migration.sql`, with a `--> statement-breakpoint` comment
  after each statement; `snapshot.json` is what `drizzle-kit generate` wrote for the schema.
  `runMigrations(db, folder?)` (`migration-runner.ts`) is the own runner of section 8, over
  `readMigrationFiles`: it plans without writing, so an up-to-date database takes no write lock,
  then plans again inside one immediate transaction, with foreign keys off around it and
  `PRAGMA foreign_key_check` before the commit. All pending migrations run in that one
  transaction, all or none, as Drizzle's own migrator does, where the old runner used one per
  migration. History goes to `__drizzle_migrations` in Drizzle's columns. A legacy history of
  exactly the baseline is adopted (the baseline recorded, `schema_migrations` dropped, no data
  touched); an empty one gets the baseline run; any other is refused with the old error text. A
  history that names a migration this version lacks fails with an error that says a newer version
  of the app migrated the database and names the unknown migrations. The builds copy each
  `migration.sql` to `dist/migrations/<migration>/`. `drizzle.config.ts` sits at the workspace
  root; Prettier skips the snapshots and GitHub collapses them (`.gitattributes`).
- **One-way takeover.** A build from before SW-86 cannot open an adopted database: its runner
  finds no `schema_migrations` row and runs the baseline again, which fails with
  `table campaigns already exists` inside its transaction. It leaves an empty `schema_migrations`,
  which the next start of a current build drops. The README says so.
- **The schema.** 35 tables in six files, with explicit column names, the hand-added `unique()` of
  `turns`, `progression_records` and `relationship_states`, the two `DEFERRABLE` foreign keys
  declared without the clause, and no FTS5 table. CHECKs are named `<table>_<column>_check`
  (the baseline's are unnamed; the names reach only DDL that drizzle-kit writes). No `enum` on text
  columns and no JSON mode (8.2). `schema/schema.spec.ts` builds a database from the DDL that
  drizzle-kit's API generates for the schema and compares it with one built by the old runner,
  table by table through `PRAGMA table_xinfo`, `foreign_key_list`, `index_list` and
  `index_xinfo` plus the CHECK texts: equal except the two `DEFERRABLE` clauses and the FTS5
  tables, which it names. It also asserts that the newest snapshot matches the schema.
- **Audit on Drizzle.** `DrizzleEventLogRepository`, `DrizzleTurnRepository` and
  `DrizzleExplanationRepository`, written to 8.2: the helpers rethrow the driver's errors, the zod
  row schemas and labels stay, and the queries are built per call instead of prepared in the
  constructor. Specs elsewhere build them on `drizzleDatabaseOn(db)`.
- **Forced outside audit.** With `GameDb` typed by `@types/better-sqlite3`,
  `ReturnType<GameDb['prepare']>` no longer means a statement that takes any parameters, so rules'
  and combat's write statements are typed `{ run(...params: unknown[]): RunResult }`, and rules'
  spec for a non-FTS search error drops the FTS5 table after the repository prepared its
  statements, instead of handing it a hand-built connection.
- **Specs.** `migration-runner.spec.ts` covers a new database, adoption with every row unchanged
  (FTS5 tables included), a second start that writes nothing, an adopted schema byte-equal to a new
  one in `sqlite_master`, an empty legacy history, a newer history, a table rebuild that keeps the
  child rows, and a migration that leaves an orphan row rolled back.
  `apps/mcp-server-e2e/src/legacy-database.spec.ts` plays a turn through the live session and the
  MCP server on a database the old runner created, with an earlier session in it, and checks the
  rows stayed. `migrateTheLegacyWay` (`@storywarden/core/testing`) builds such a database. Across
  the workspace the lines with `it(` went from 1074 to 1094 and `expect(` from 2654 to 2717.

### How SW-87 applied it

Rules on Drizzle, written to 8.2:

- **The adapter.** `DrizzleRulesRepository` keeps its split: `PackIndexer`, `RulesSections`,
  `CompendiumLookup`, `CompendiumSearch`, `RelatedRecords` and `PlayBundleBuilder` in
  `drizzle-rules-repository/`, each building its queries per call. `rows.ts` holds the row shapes
  with their labels and the column selections. Stored JSON is parsed with core's
  `parseJsonColumn`, whose texts are those of rules' own parser, which it replaces.
- **Full-text search stays pack-scoped.** Both searches select from the FTS5 table with
  ``.from(sql`rules_sections_fts`)`` (or `compendium_records_fts`) and raw fields, with the pack,
  the kind and the `MATCH` term as bound parameters of raw `sql` conditions and `ORDER BY rank`;
  the compendium search joins `compendium_records` on the three key columns, as before. The pack
  condition stays in the query, and the leakage specs pin it. An FTS5 syntax error still reaches
  `isInvalidSearchTermError` as the driver's `SQLITE_ERROR`, so a malformed term still finds
  nothing.
- **Other raw `sql`.** The name lookup's `= ? COLLATE NOCASE`, the listing ordered by
  `name COLLATE NOCASE`, and the alias lookup's join on `json_each`
  (``innerJoin(sql`json_each(…) AS aliases`, sql`1 = 1`)``).
- **Pack indexing.** The three `INSERT OR REPLACE` statements and the FTS5 inserts and deletes are
  raw statements through `runStatement`; the other deletes and the inserts of facets and
  relationships use the builders. The raw inserts bind every value with `sql.param` (`valuesOf`):
  a bare `${undefined}` in a `sql` template renders nothing, while better-sqlite3 binds `undefined`
  as NULL, which `INSERT OR REPLACE` replaces with the column's default, so a section built in
  code without `source` still stores `[]`, which a spec pins. `indexPack` keeps its one transaction.
- **One diagnostic changed.** Drizzle decodes an INTEGER column with `Number`, so text stored in
  one (a corrupt `play_bundle_recipes.max_records`) is read as `NaN`, and the row check reports
  `expected number, received NaN` instead of `received string`; the label and the path stay, and
  the corrupt-row spec pins the new text. Audit's integer columns have read this way since SW-86.
- **Specs.** The spec for a non-FTS search error drops the FTS5 table before searching, with no
  prepared statement involved. No assertion was dropped.

### How SW-89 applied it

Combat's adapters on Drizzle, written to 8.2:

- **Adapters.** `DrizzleProgressionRepository`, and `DrizzleCombatStateRepository` with its eight
  table classes in `drizzle-combat-state-repository/`, one per table as before. The table classes
  take the Drizzle client and build each query where it runs. Every statement was compared with the
  one it replaces, as the SQL Drizzle hands the driver: the same columns, conditions, `ORDER BY`
  terms and conflict clauses, except that the progression insert also writes `created_at`, as
  `CURRENT_TIMESTAMP` from the schema's default, which the old `INSERT` left to the database's
  default of the same value. The only `RETURNING` is the progression insert's `created_at`, now
  `.returning({ createdAt })` read through `selectRow`. Literals the old SQL wrote inline
  (`scope_type = 'session'`, `status = 'active'`) are bound parameters, with the same results.
- **The roster diff.** `CombatantStateTable.replace` keeps what SW-69 made it do: it refuses a
  roster that repeats a combatant id before writing, deletes only the combatants that leave, with
  their action slots, and upserts the others in place. Its statements are built per call, as 8.2
  says, where the raw-SQL version prepared them once in its constructor; the SQL is the same.
- **Session scopes.** The elapsed-time and counter lists had the same `WHERE` clause written out
  twice: a scope belongs to a session when it is the session, one of its encounters, a combatant of
  those encounters or a character of its campaign. Both tables now build it with
  `inSessionScopes(db, columns, sessionId)` (`session-scopes.ts`), from `inArray` over subqueries
  and `eq` against the scalar subquery of the session's campaign.
- **Specs.** The adapters are built on `drizzleDatabaseOn(db)`; no assertion changed. One new spec
  pins which scopes the two lists return and their order across two campaigns, the branches the
  rewritten `WHERE` clause has. It passes on the raw-SQL adapter too.

### How SW-91 applied it

The CQRS foundation, with checks as the pilot (7.7). Where it forced a choice the sections above
leave open, or had to deviate:

- **`CqrsModule` in `PlayModule`, not in each app's root module.** The issue named the app root
  modules; `PlayModule.forRoot` is the root of every runtime context, the ones the live session's
  specs and the module example harness create without an app included, so it imports
  `CqrsModule.forRoot()` once and the apps get the buses through it (4.1, 7.7).
- **The shared kernel's entity base.** `Entity` (`libs/shared/src/domain/entity.ts`) has an id and
  `equals`, true for the same class and id. `AggregateRoot` does not extend it: it already extends
  `@nestjs/cqrs`'s `AggregateRoot`, and it carries its id the same way. A spec of `AggregateRoot`
  merges a real `EventPublisher` and checks that `commit()` reaches an `@EventsHandler`.
- **No aggregate in checks.** The issue expected handlers to load and save an aggregate; checks
  holds no state, so the resolutions are stateless domain functions over value objects
  (`check-resolution.ts`), and each handler publishes its event with `EventBus.publish` after the
  audit append. `ChecksService` and `CheckLookup` are gone: the four tools dispatch
  `ResolveCheckCommand`, `ResolveSaveCommand`, `ResolveAttackCommand` and `ResolveContestCommand`;
  the handlers ask `GetCheckProfileQuery` for the profile through the query bus and read the
  subjects through `CheckSubjects`.
- **No transaction.** Each resolution writes one row, the `resolution_resolved` entry, and wrote it
  without a transaction before, so the handlers run no `TransactionRunner` (7.7, step 2).
- **Awaits in handlers.** Before CQRS each tool ran its reads and its write in one synchronous
  call; a handler is `async`, and the MCP SDK runs pipelined requests side by side, so another call
  can run at each `await`. The checks handlers await only the profile, which no call changes, and
  read the subjects, resolve and append in one synchronous segment. 7.7 makes that the rule
  (step 2), so a stateful context never loads, awaits and saves.
- **Value objects.** `DiceExpression`, `Modifier`, `CheckOutcome` and `CheckVisibility`, the last
  named for checks because `Visibility` is the audit visibility of the shared kernel; the union it
  wraps became `CheckVisibilityLevel`. The results stay plain data. `rollDice` left the public API
  (nothing outside checks used it); `roll_dice` calls `DiceExpression.parse(notation).roll(seed)`.
- **Errors.** Five classes for the ten texts, each text unchanged: the four rules a request can
  break share `InvalidCheckRequestError`, with a factory each.
- **One behaviour change, from SW-42:** `resolution_resolved` events carry the turn id and policy
  version of the turn in progress, read at the append, so a failed resolution still never reads the
  turn context file (the corrupt turn context spec keeps its assertions). A successful resolution
  with a corrupt turn context file now fails at the append and writes nothing, as every other logged
  mutation does; that spec's second test pins it on the MCP server's registry.
  `rules-checks-combat.spec.ts` checks the turn of a hidden check rolled in process during a GM
  turn, and the golden session the same through the MCP server process. `/explain-turn` lists the
  turn's structured explanations only, so a hidden check still does not appear there; that part of
  SW-42 stays open.
- **The module example harness** dispatches the resolve commands with the example's session, so a
  resolution example now also writes its `resolution_resolved` row into the example's in-memory
  database, as a cadence example writes its progression records. Its results are unchanged.
- **Unchanged:** the `tools/list` snapshot, the tool order (57 and 56), every error text, and every
  tool output and event payload byte for byte, `JSON.stringify` against `main`'s `ChecksService`
  and `ChecksTools` over 510 resolution calls (322 logged results, 188 errors, every source, edge,
  visibility, override and classification) and 42 dice rolls; only the events' turn metadata
  differs, as intended.
- **Specs.** checks' `testing/` replaced `createChecksService` and `createCheckLookup` with
  `openChecks`, `closeChecks` and `checksSession`. The service's behaviour spec runs through the
  command bus as `resolution-commands.spec.ts` with its assertions; the lookup spec split into
  `check-subjects.spec.ts` and `get-check-profile.handler.spec.ts`; the logging assertions of the
  tool spec moved to the handler specs, and the tool spec checks the dispatched commands. Across the
  workspace the lines with `it(` went from 1144 to 1175 and `expect(` from 2840 to 2922.

### How SW-103 applied it

- **No entry files.** With the TUI (SW-84) and the MCP server (SW-85) on their own root modules,
  play's last two entry files had callers in specs only, so they moved into play's `testing/`:
  `createLiveSession` to `testing/live-session.ts` and `createPlayApplication` to
  `testing/play-application.ts`. The move changed only paths and import lines. `.entry.ts` left the
  suffix list (3.1) and the layer table (1.6), the root-file pattern of the layer rule
  (`eslint/layers.mjs`) names only `index.ts` and the module files, and `tools/architecture`
  expects no file at a library's root besides those and specs.

### How SW-88 applied it

Characters' seven repositories on Drizzle, by 8.2:

- **Adapters.** `DrizzleCharacterRepository` (its queries, commands and row parsing in
  `drizzle-character-repository/`), `DrizzleCharacterDerivedStateRepository`,
  `DrizzleRuntimeSubjectResourceRepository`, `DrizzleRuntimeSubjectEffectRepository`,
  `DrizzleOwnedItemRepository`, `DrizzlePreparedPowerRepository` and
  `DrizzleEncounterEntityRepository`. None opens a transaction: the services keep theirs on the
  `TransactionRunner`. None had `RETURNING`, `INSERT OR REPLACE` or `INSERT OR IGNORE`.
  `createCharacterProviders` takes the Drizzle client as its `database`.
- **Conflict clauses.** The three upserts (`runtime_characters`,
  `character_derived_state_documents`, `runtime_subject_resource_states`) are `onConflictDoUpdate`
  with every `excluded.` term and `` updatedAt: sql`CURRENT_TIMESTAMP` ``. Prepared powers'
  `ON CONFLICT (…) DO NOTHING` names its target, so it is `onConflictDoNothing({ target: [...] })`,
  which writes the same clause: only a conflict on that key is skipped, and the stored row keeps
  its `prepared_at`.
- **`undefined` in an update.** Drizzle leaves a key whose value is `undefined` out of `SET`, where
  the raw statement bound `NULL`. `updateStatus` and `updateLocation` keep the `?? null` they
  already had, so an effect without an end and an item moved without an assignment key still clear
  `ended_at` and `assignment_key`.
- **One difference, on a hand-edited database only.** Drizzle decodes an integer column with
  `Number`, so a non-numeric text in `runtime_characters.sheet_version` (the one integer column here
  without a `typeof` CHECK) still fails the row check at the read, with the same label and path,
  but zod's detail reads `received NaN` instead of `received string`.
- **Proof.** Before the raw-SQL adapters went, a throwaway harness made the same 144 calls on the
  old and the new adapters, each on a fresh database, and compared every result, every error's
  message and code, and every row of the seven tables afterwards: equal except that detail. The
  repository specs pin what it checked: an upsert replaces the columns, keeps `created_at` and
  refreshes `updated_at`, the order with its tie-breakers, the driver's constraint errors with
  their codes, the JSON column errors, and writes inside the caller's transaction. Across the
  workspace the lines with `it(` went from 1319 to 1350 and `expect(` from 2753 to 2827.

### How SW-90 applied it

Campaigns' and narrative's ten adapters on Drizzle, written to 8.2. Where it forced a choice:

- **Adapters.** `DrizzleCampaignRepository`, `DrizzlePolicyVersionRepository`,
  `DrizzleSessionRepository`, `DrizzleCanonRepository` and `DrizzleCheckpointRepository`;
  `DrizzleNarrativeRefRepository`, `DrizzleRelationshipStateRepository`,
  `DrizzleNarrativeConsequenceRepository`, `DrizzleNarrativeThreadRepository` and
  `DrizzlePendingNarrativeInfluenceRepository`. The split ones keep their collaborators; the
  relationship repository's queries and commands share their columns through
  `drizzle-relationship-state-repository/rows.ts`. `createCampaignProviders` and
  `createNarrativeProviders` take `drizzle: DrizzleDatabase` in place of `database: GameDatabase`.
- **Conflict clauses.** The upserts of policy versions (each with its own `COALESCE` order of
  `activated_at`), scene states, narrative refs and relationships (by their natural key) are
  `onConflictDoUpdate` with the old `excluded.` and `CURRENT_TIMESTAMP` terms. `ensure` of a
  campaign and of a session had `ON CONFLICT (id) DO NOTHING`, which becomes
  `onConflictDoNothing({ target: … .id })`: both skip only a conflict on that target. The policy
  seed's `INSERT OR IGNORE INTO campaign_policy_versions` stays one raw statement.
- **Transactions.** Unchanged: `create` and `ensure` run the campaign insert and the policy seed in
  one transaction, the seed's sync nests as a savepoint, `setActivePolicy` wraps the sync, and each
  policy version upsert and activation runs in one transaction.
  `campaigns-and-policy.transactions.spec.ts` pins that trace. `openTracedDatabase`
  (`@storywarden/core/testing`) opens a migrated in-memory database whose better-sqlite3 `verbose`
  callback records every statement, the transaction statements included; the spec keeps those and
  the writes, each named by verb, table, conflict clause and the columns it sets, sorted, because
  Drizzle writes a `SET` clause in the table's column order. It passed on the raw-SQL adapters
  before the move and passes after it, the failing seed's `ROLLBACK` and the failed sync's
  `ROLLBACK TO` included, unchanged apart from sorting the `SET` columns and one fix: its first
  version called `setActivePolicy` twice without the `locale` that `SetActivePolicyInput`
  requires, which Vitest ran but `tsc` rejects. Both calls pass `locale` now; the sync without a
  locale runs only under the seed, which the create and ensure traces pin.
- **Order and scoping.** The sessions' `(status = 'open') DESC` is
  ``desc(sql`(${sessions.status} = 'open')`)`` and the checkpoints' tie-break
  ``desc(sql`rowid`)``. Narrative's queries are scoped as before: lists by campaign, a ref by
  campaign, kind and id, a relationship, consequence or thread by its id.
- **Deferral.** Neither context has a `DEFERRABLE` foreign key; both are combat's.
- **The last raw-SQL adapters.** With campaigns and narrative, every library's adapters are on
  Drizzle. `gameDatabaseOn` lost its last callers and left `@storywarden/core/testing`;
  `drizzleDatabaseOn` builds the game database it needs itself.
- **Specs.** Across the workspace the lines with `it(` went from 1312 to 1318 and `expect(` from
  2736 to 2747, the new transaction spec.

### How SW-92 applied it

Combat as the event-sourced `CombatSession` of 7.4. Where it forced a choice the sections above
leave open, or had to deviate:

- **The aggregate.** `CombatSession` (`libs/combat/src/domain/combat-session.ts`) extends
  `VersionedAggregateRoot`, with `Encounter` and `Combatant` as entities and the session's travels
  and rests as records inside the root. Its fourteen command methods, one per mutating tool, check
  the rules in the order the old command handlers did and apply the events; its `on<Event>`
  handlers replace the projector's record appliers and keep their quirks: ending any encounter
  clears the session's active encounter, a new travel ends the active one, a new rest interrupts
  the one in progress, and a second `combat_started` of one encounter (a database written before
  SW-37 can hold one) restarts it with its roster and counters. A replayed record that names an
  encounter this session's stream never started is left out (see the first behaviour change).
- **The events.** Fifteen classes in `domain/events/`, one per progression record kind; every one
  carries the `sessionId`. `turn_started` and `turn_ended` became `CombatTurnStartedEvent` and
  `CombatTurnEndedEvent`, because a bare "turn" names the GM's turn in audit.
  `infrastructure/persistence/progression-event.mapper.ts` maps records to events and back: an
  encounter record names its encounter by its scope and an action slot record by its payload, as
  the projector read them.
- **Persisting.** `DrizzleCombatSessionRepository.save` appends the new events through
  `ProgressionRepository.appendBatch` (the same kinds, payloads, validation and sequence) and writes
  the rows of the projected state those events change, with the values the session holds after
  them (`writeReadModelChanges`, the rows mapped by `combat-session.mapper.ts`), in one
  transaction. A combatant is one upsert (`CombatStateRepository.upsertCombatant`), so a roster
  change touches only the combatants it changes, which SW-69 asked for; a new initiative order
  writes every combatant of its roster. Elapsed time is still added to its total.
- **Characters' removal of an encounter entity.** `CombatantRemover` deletes the entity's
  combatants from the projected state and writes no record. Replaying the records alone would keep
  them, and the session would decide otherwise than before (a removed wolf could take a turn, and
  the commit would then fail on the slot table's foreign key). So `load` reads what the removals
  left in each encounter's stored state and replays one `CombatantsDetachedEvent` for it, last and
  at the session's version: the combatants missing from the stored roster, and whether the stored
  active combatant is empty while the replayed one is not. The second matters when a removed
  active combatant joins again: its row comes back, but the active place the removal emptied
  stays empty until a turn starts. After a removal, the only record that can name a removed
  combatant adds it again, and only a later turn fills the active place, so replaying the removal
  last changes nothing else. SW-105 tracks giving the removal a record of its own.
- **Version and concurrency.** `appendBatch` takes `afterSequence`, the version the change was
  decided on, and throws `StaleCombatSessionError`, appending nothing, when the session moved on.
  The handlers await nothing: `CombatChanges` reads the definitions, then loads, changes and saves
  the session, runs the side effects, appends the `progression_committed` entry and reads the
  snapshot in one synchronous `TransactionRunner.run`, and publishes the events after the commit
  (7.7). The old guards ran just before the transaction; the transaction holds the same writes.
  `combat-commands.concurrency.spec.ts` starts two tool calls on one encounter before awaiting
  either, and the repository spec saves a session another save overtook.
- **Side effects** (effect expiry, recovery) run in `CombatChanges` after the save, in the
  transaction and in record order, through `ProgressionSideEffects`: an application service, not a
  domain service, because it calls characters' services, which a domain may not inject. It reads a
  round's combatants from the projected state after the save, in roster order, as before.
- **Reads.** `get_cadence_state` and play's GM context packet ask `GetCombatStateQuery`, so play's
  `buildNarrationContext` and `buildLifecycleContext` became async. `start_combat` reads whether
  any session's encounter has the requested id from the projected state, in its transaction,
  because the session cannot see other sessions' encounters. `combatCommandFor` turns a module
  example's cadence command into its command class for play's harness; `CombatService` and
  `CombatProjector` are gone.
- **Behaviour changes, intended:**
  1. A combat command reaches only its own session's encounters, because the stream is the session.
     Before, `end_combat`, `add_combatant` and the other encounter commands could act on another
     session's encounter by its id (a part of SW-27). An id that any session's encounter has is
     still refused by `start_combat`.
  2. A stored progression record that no longer matches its kind now fails every combat command of
     its session, with `Stored progression record … does not match its kind`, because loading the
     session reads every record, still strictly (the invariant in `invariants.md`). Only a record
     edited by hand can fail: every database the app opens was created after SW-24's schema
     baseline, which refuses older ones, SW-24 came after SW-25's payload schemas, and those
     schemas have not changed since, so every stored record passed them on append. The older
     shapes (a whole `add_combatant` command as the payload, `characterId` combatants,
     `characterIds` rests) exist only in databases SW-24 refuses. The rest's metadata in the
     projected state is no longer read:
     `complete_rest` takes the resting characters from the `rest_started` event, so the old
     `Metadata of active rest … is invalid` error is gone, and its spec corrupts a record instead.
  3. On a database whose projected state was written before SW-69, when a roster change wiped every
     combatant's slots, the session decides on the slots its records opened, and a change writes a
     combatant's slots back from them.
  4. `set_travel_pace` and `start_rest` refuse a travel or rest id that another session's travel or
     rest has, with a `StateOfAnotherSessionError`:
     `Travel state belongs to another session: <id>` or `Rest state belongs to another session: <id>`.
     Before, the upsert rewrote that session's row. The handler reads the row's session from the
     projected state, as `start_combat` reads an encounter id, and a session still takes the id of
     its own travel or rest again. The upserts of encounters, travels and rests also carry
     `WHERE <table>.session_id = excluded.session_id`, so a conflict never updates another
     session's row.
- **Proof.** `libs/combat/src/testing/fixtures/projector-written-session.json` is a database
  written by the combat service and projector before this change: 48 records from 25 commands that
  cover every record kind and one removal of an encounter entity, its projected state and snapshot,
  and the answers and rows of 15 follow-up commands, errors included.
  `drizzle-combat-session.repository.replay.spec.ts` loads it, checks that the replayed session
  holds exactly the stored rows, and that the follow-ups answer and write as they did.
- **Unchanged:** the `tools/list` snapshot, the tool order (57 and 56), every error text (now the
  messages of domain error classes such as `ActiveEncounterNotFoundError`), the tool results, the
  `progression_committed` rows and the golden session.
- **Specs.** The combat service's behaviour specs run through the command bus on `openCombat`
  (`testing/combat-fixture.ts`) with their assertions; the projector spec became the session
  repository's spec, the events now saved where records were projected. New: the aggregate specs
  (`combat-session.*.spec.ts`, given a history from `givenHistory`, when a command, then events),
  `combat-changes.spec.ts` (published events, the audit entry, a refused change that reads no turn
  and stores nothing), the replay and concurrency specs. Across the workspace, against `main` with
  SW-93 and SW-95 merged, the lines with `it(` went from 1326 to 1377 and `expect(` from 3262 to 3413.

### How SW-93 applied it

Narrative on CQRS, by 7.7, with aggregates that guard their lifecycle (SW-38). Where it forced a
choice the sections above leave open, or had to deviate:

- **Aggregates.** `RelationshipState`, `NarrativeConsequence` and `NarrativeThread` extend
  `NarrativeState` (`domain/narrative-state.ts`), an `AggregateRoot` that holds what every state
  shares: promotion, which changes only by `promote`, and the lifecycle, a status that ends in one
  of the terminal statuses of its type (`resolve`), after which its status never changes again
  (promotion still can).
  A thread opens and advances, a relationship is created and updated, a consequence is recorded and
  never edited. The issue offered an entity or a value object for a registered NPC or location;
  it has a repository and a lifecycle of its own, so `RegisteredNarrativeRef` is an aggregate root
  too, with `<refKind>:<refId>` as its id inside its campaign. Each aggregate stores its state:
  `restore` builds it from a row, `toData()` hands its state to the repository.
- **Typed refs and kinds.** A typed ref is the value object `TypedRef`; the plain union keeps its
  name, `NarrativeRef`, as 7.7 asks. The kind catalog is the domain service `NarrativeKindCatalog`,
  which hands out a `RelationshipKind`, `ConsequenceKind` or `ThreadKind` with the rules its
  definition sets (role ref kinds, endpoint order, value modes, scopes, detail schema, visibility).
  `NarrativeKindCatalogs`, which compiles a pin's catalog once, became an application provider.
- **Repositories speak aggregates.** Each port keeps its row reads (`get`, `listByCampaign`), which
  the queries and the handlers' read-backs use, and loads and stores the aggregate: `load` (and
  `loadByNaturalKey` for relationships) and `save`, plus `add` for a new consequence or thread. The
  ref and relationship saves are the upserts they were; a thread's save updates its title, summary,
  promotion and status in one statement, a consequence's its promotion and status, where the
  targeted updates wrote the same values before. `NarrativeRefRepository.updateStatus`, which no
  production code called, is gone; specs store a retired ref by saving a restored one.
- **Commands and queries.** The eight narrative tools dispatch `RegisterNarrativeRefCommand`,
  `UpsertRelationshipStateCommand`, `RecordNarrativeConsequenceCommand`,
  `AdvanceNarrativeThreadCommand`, `PromoteNarrativeStateCommand`, `ResolveNarrativeStateCommand`
  and `RecordNarrativeInfluenceCommand`, and the query `ListNarrativeStateQuery`; they keep
  `assertToolOutput`, which narrows a loosely typed row to the output schema with the registry's
  own message. Each handler runs its reads, rules and writes in one synchronous segment inside
  `transactions.run`, with no `await` (7.7, step 2): the kind catalog is read there too, because a
  missing module must not win over a ref that does not resolve, as before. With nothing to await,
  a handler's `execute` is not `async`, as 7.7 shows, but returns `promiseTry(() => …)`, as checks'
  `GetCheckProfileHandler` does, so a thrown error still rejects the bus's promise. The context packet is
  `GetNarrativeContextQuery`, over the pure projection `projectNarrativeContext` in
  `domain/read-models/narrative-context.read-model.ts`; play's context builders dispatch it, so
  `buildNarrationContext` and `buildLifecycleContext` became asynchronous and the turn and the
  lifecycle await them, the one change in play's code. `NarrativeStateService` and
  `NarrativeContextService` are gone.
- **Audit entries from the events.** Each change records one event whose payload is what its
  event-log entry stored before, key for key: `NarrativeRefRegisteredEvent`,
  `RelationshipStateChangedEvent`, `NarrativeConsequenceRecordedEvent`,
  `NarrativeThreadChangedEvent` (opening and advancing share `narrative_thread_changed`, so the
  event is not named `ThreadAdvancedEvent`), `NarrativeStatePromotedEvent` and
  `NarrativeStateResolvedEvent`. A handler saves the aggregate, reads the row back, appends one
  entry per uncommitted event with the state's visibility and `session.turn`
  (`append-narrative-audit.ts`), all in its transaction, and commits the aggregate after it (7.3,
  7.5). `RecordNarrativeInfluenceHandler` has no aggregate and publishes
  `NarrativeInfluenceRecordedEvent` with `EventBus.publish`.
- **Pending influences stay a service.** Play's session setup drains them and its turn flow
  finalizes and discards them, synchronously; turning those calls into commands would make the
  session setup asynchronous, which is SW-97's turn flow. `NarrativeInfluenceService` keeps
  `finalizePending`, `drainPending`, `discardPending` and `persist`, which the influence command
  shares, with their semantics and audit linkage.
- **Errors.** Domain classes with today's texts: `NarrativeStateNotFoundError`,
  `NarrativeRefNotFoundError`, `UnknownNarrativeKindError`, `NarrativeKindViolationError`,
  `NarrativeLifecycleError` and `NarrativeInfluenceError`, with a factory per rule.
- **Intended changes, from SW-38**, each a `NarrativeLifecycleError`. Every new check runs after
  all the checks that existed, so a request that failed before fails with the same text.
  - Advancing a thread that is `resolved`, `closed` or `superseded`, with or without a next status:
    `Cannot advance thread <id>: it is <status>`.
  - Upserting a relationship that is `retired` or `superseded`:
    `Cannot update relationship <id>: it is <status>`.
  - Upserting a stored relationship with another visibility or promotion, which the upsert ignored:
    `Cannot change relationship visibility for <id>` and
    `Cannot change relationship promotion for <id>`, the texts a thread advance uses.
  - Resolving a state that is already terminal: `Cannot resolve <stateType> <id>: it is <status>`.
  - Naming a state as its own replacement:
    `Cannot resolve <stateType> <id>: a state cannot replace itself`.
  - Registering a retired NPC or location ref again, which made it active (the owner's decision):
    `Cannot register narrative ref <refKind>:<refId>: it is retired`.

  Promoting a terminal state and moving a thread between `open` and `advanced` stay allowed.

- **Unchanged:** the `tools/list` snapshot, the tool order (57 and 56), every other error text,
  and every tool output, event payload and stored row: a throwaway harness made the same 76 calls
  of the eight narrative tools through the MCP server's registry on `main` and on this branch (35
  results and 41 errors, every existing rule and error), and compared the outputs, the error texts,
  the event log and the narrative tables, with ids and timestamps normalized. They were equal, except
  for the order of two relationships updated in the same second, whose tie-break is their random
  ids.
- **Specs.** narrative's `testing/` has `openNarrative`, the handlers on real buses over an
  in-memory database, and `closeNarrative`; `createNarrativeProviders` keeps the repositories and
  the influence service, and `testing/index.ts` exports the aggregates, which play's specs seed
  rows with. The old service spec runs through the buses as `narrative-state-commands.spec.ts`;
  its one changed assertion is the upsert that asked a promoted relationship for promotion `none`,
  which now fails. `narrative-state-commands.lifecycle.spec.ts` covers each SW-38 rejection through
  the buses, the aggregate specs every lifecycle transition, and a spec per handler the audit
  entries, the published events and that a failed command logs and publishes nothing. Across the
  workspace the lines with `it(` went from 1392 to 1449 and `expect(` from 2922 to 3107.

### How SW-95 applied it

Campaigns on CQRS, by 7.7. Where it forced a choice the sections above leave open, or had to
deviate:

- **Aggregates.** `Campaign` (`domain/campaign.ts`) holds its pin, frozen when it is created and
  never changed (`ensure` of an existing id keeps the stored pin), its locale and its policy
  versions as `PolicyVersion` entities (`domain/policy-version.ts`): draft, active and superseded,
  the names the table stores (the issue said retired), with one active. It drafts its next version,
  numbered after the active one and every version it has, and activates a version, superseding the
  active one and taking the locale of its policy; it refuses a version it does not have. `Session`
  (`domain/session.ts`) holds its lifecycle and its scene, the `Scene` value object
  (`domain/value-objects/scene.ts`, the rules of the former `coerceSceneState`): it starts with the
  recap and the scene of the session before it, updates its scene, settles at the default scene
  when it has none, and ends once. Both are roots that store their state (7.3).
- **Checkpoint and canon entry are records.** Each is written once and never changes, so an
  aggregate would only wrap its constructor (7.7, "Aggregates or not"). `SaveCheckpointHandler`
  and `WriteCampaignDraftHandler` publish `CheckpointSavedEvent` and `CampaignDraftWrittenEvent`
  with `EventBus.publish`, as checks does.
- **Commands and queries.** `CreateCampaignCommand`, `EnsureCampaignCommand`,
  `DraftPolicyVersionCommand`, `ActivatePolicyVersionCommand`, `StartSessionCommand` (the open
  session, or the next one, `Session N`, with the carry-over), `EnsureSessionCommand`,
  `EndSessionCommand`, `UpdateSceneCommand`, `SaveCheckpointCommand` and
  `WriteCampaignDraftCommand`; `GetCampaignQuery`, `ListCampaignsQuery` (each campaign with its most
  recent session, `domain/read-models/campaign-listing.read-model.ts`), `GetActivePolicyQuery`,
  `DiffPolicyVersionsQuery`, `GetSceneStateQuery` and `GetCheckpointQuery`. The scene tools dispatch
  four of them; play dispatches the rest, from the facade, the session opening, the live session's
  setup, its handle, its end and the studio. `PolicyService`, `CheckpointService` and
  `StudioService` are gone. A command or query without a campaign or session yet (creating, ensuring
  and listing campaigns, writing a draft) takes its input alone, and `GetCheckpointQuery` takes only
  the id, because checkpoints are stored by id alone (SW-27).
- **What stays on the ports until SW-97.** Play's reads inside the GM turn and its context packet
  (the session's recap and scene, the campaign row for the runtime resources, the session's title
  for the handle) and the turn's recap write stay on the repository ports: SW-97 rebuilds the turn
  as `PlayTurnHandler`. The module example harness seeds its campaign and session through the
  repositories, as a fixture does, and the MCP server's `SessionTools` checks the campaign and
  session rows through them.
- **The facade's API.** A bus answers with a promise, so `Storywarden.createCampaign`,
  `Storywarden.listCampaigns` and the four `SessionPolicy` methods return promises, and the TUI
  awaits them (`routes-campaign.ts`, `routes-dialog.ts`, `routes-session.ts`, its fake facade). The
  replies the player reads are unchanged. Inside play, `LiveSessions.open`,
  `LiveSessionSetups.setUp` and `LocalStudios.create` became async.
- **The studio as a command.** The draft agent stays in play (2.2): `LocalStudios` runs it and
  dispatches `WriteCampaignDraftCommand` with the draft, so no callback crosses the bus. The handler
  writes the file and promotes it to canon as `StudioService.generateCampaign` did, with the same
  rollback and errors.
- **Persisting.** The repositories keep their writes, whose transactions the SW-90 trace pins
  (`campaigns-and-policy.transactions.spec.ts`, unchanged). A handler loads the aggregate with the
  new `load` of `CampaignRepository` (the row and its policy version rows) or `SessionRepository`
  (the row and its scene), calls its method, and saves the change with the repository write that
  matches it. `create` of both repositories takes the id of the aggregate it saves.
- **Transactions unchanged.** `CreateCampaignHandler` runs the insert, the seed and the policy file
  in one transaction, as the facade did since SW-83. Ensuring a campaign, drafting and activating a
  policy version, starting a session, updating a scene and saving a checkpoint keep their writes
  outside a common transaction, as before, because section 8 keeps every boundary; 7.7, step 2,
  would put them in one. SW-104 settles that. One case moved: a session start whose carry-over
  write (recap or scene) fails now leaves the new session open without its carry-over, where the
  session opening used to close it again; SW-104 covers it. Each handler loads, decides and writes in one
  synchronous segment (`promiseTry`), so no tool call runs in between; only
  `WriteCampaignDraftHandler` awaits, for its file writes, before the canon insert, which depends on
  nothing they read.
- **Two intended behaviour changes:**
  - From SW-42: `scene_updated` carries the turn id and policy version of the turn in progress.
    `UpdateSceneHandler` reads the turn once the update is valid and before its first write, so a
    refused update never reads the turn context file, and with a corrupt turn context file an
    update fails with nothing saved; `session-tools.corrupt-turn-context.spec.ts` moved
    `update_scene_state` from the tools that ignore the turn to the ones that fail.
    `checkpoint_saved` and `policy_change` still carry no turn, as before.
  - From SW-55, the owner's decision: a second `end()` does nothing. `Session.end()` closes an
    open session once, so `EndSessionCommand` on a closed or missing session writes and publishes
    nothing. The wrap-up narration runs in play before the close, so `LiveNarrations` keeps the
    promise of a handle's first `end()` and every later call returns it: no second narration, no
    second event, no error, the same result. A handle whose session another handle ended (two
    `resumeCampaign` calls on one open session) narrates and writes nothing either, and resolves
    with the new `SessionEndResult` kind `already_ended`, which the TUI shows as "Session ended."
    Two handles that end the same session at the same moment both find it open and both narrate,
    because the narration is awaited before the close. `lifecycle-and-turns.spec.ts` pins a second
    call, two overlapping ones, and a second handle.
- **Unchanged otherwise:** the `tools/list` snapshot, the tool order (57 and 56), every error text,
  event payload and policy file. Three paths that no caller reaches changed: `update_scene_state`
  for a session without a row fails with `Missing session: <id>` instead of the foreign key error;
  a campaign that a studio creates on its own gets its default policy file, as every created
  campaign does (the live session creates its campaign before its studio); and activating a version
  for a campaign without a row fails with the same "Cannot activate missing policy version" text,
  now from the handler. `TuiModule`'s spec initializes its module, as the TUI's application context
  does, so the buses know the handlers.
- **Specs.** campaigns' `testing/` has `openCampaigns` and `closeCampaigns`, the handlers on real
  buses over the Drizzle adapters in a data directory of their own; `createCampaignProviders`
  builds the adapters only. The service specs run through the buses with their assertions
  (`policy-commands.spec.ts`, `save-checkpoint.handler.spec.ts`,
  `write-campaign-draft.handler.spec.ts`); the scene tools spec checks the commands it dispatches.
  Across the workspace, against main after SW-93, the lines with `it(` went from 1231 to 1287 and
  `expect(` from 3107 to 3262.

### How SW-96 applied it

Rules, game-systems and audit on CQRS (7.7). Where it forced a choice the sections above leave
open, or had to deviate:

- **Rules.** The compendium tools dispatch `GetCompendiumEntryQuery`, `GetCompendiumRecordsQuery`,
  `GetRelatedRecordsQuery` and `GetPlayBundleQuery`, each with the campaign and the tool's request;
  the handlers take the pack id from the pin (`pinnedRulesPackId` over `RulesSystemSource`). Pack
  indexing is `IndexRulesPackCommand(campaign)`, which builds the pack from the pinned module; the
  repository keeps its one transaction. `lookup_rules` dispatches `LookUpRulesCommand`, not the
  query the issue named, because the lookup appends `rules_lookup` and 7.7 makes every write a
  command; `/rules` dispatches the same command and shows its first hit. Rules has no aggregate:
  only indexing writes a pack.
- **Rules search is pack-scoped by construction (SW-39).** `RulesRepository.search` takes
  `{ packId, term }` with a required `packId`, as every compendium lookup does, and the FTS query
  lost its unscoped branch. A type-level spec pins that every lookup's pack id is a required
  string, and the spec that showed an unscoped search return both packs now shows a search read
  only its own. The handlers take the pack from the pin and set it after the request's fields, so
  neither a tool nor a request that carries a `packId` of its own can name another pack.
- **`rules_lookup` carries its turn (SW-42's part).** The handler appends with `session.turn`, read
  at the append, so a lookup during a GM turn belongs to that turn, and a failed search never reads
  the turn. With a corrupt turn context file `lookup_rules` now fails at its append and logs
  nothing, as every other logged call does; `session-tools.corrupt-turn-context.spec.ts` pins it,
  and `rules-checks-combat.spec.ts` checks the turn of a lookup made during a GM turn.
- **Audit.** `StartTurnCommand`, `RecordGmResponseCommand`, `CompleteTurnCommand` and
  `FailTurnCommand`, which play's GM turn dispatches (and the module example harness
  `StartTurnCommand`); `GetOwnerAuditQuery` and `GetTurnExplanationQuery`, which play's
  `SessionAudits` dispatches for `/audit` and `/explain-turn`. The turn's checks (the session, the
  active policy version, the in-progress status, the linked events) stay in
  `DrizzleTurnRepository`, inside the transaction each write runs in, because each reads rows of
  other tables; each handler makes one repository call, so none needs `TransactionRunner`. The
  dossier compares the turn's policy version with the campaign's active one, which audit cannot
  read: `SessionAudits` reads the campaign first, as before, and passes the version as a field of
  the query (per-call data, 5.2). The owner audit's merge moved from play into audit's domain
  (`ownerAuditOf`). `AuditModule` no longer exports `TurnRepository`, which only its handlers
  inject.
- **No command records an explanation.** The issue listed one. The only writer, narrative's
  influence service, stores each explanation in the transaction that appends its event and deletes
  the pending influence, and a command dispatched through the bus would run outside it (7.5). So
  `ExplanationRepository` stays a port that other contexts write, as the event log does.
- **Game systems.** `ListInstalledSystemsQuery`, `GetSystemModuleQuery` and `CheckModulesQuery`.
  Their handlers live in `application/`, so they read the registry through a new port,
  `SystemModuleCatalog`, which `GameSystemRegistry` extends (bound with `useExisting`; the other
  contexts' system ports keep their delegating adapters), and `GameSystemsOptions` moved from
  `infrastructure/` to `application/`. `CheckModulesHandler` reads the built-in providers through
  characters' `AdvancementProviders`, which `GameSystemsModule` binds for its own handlers;
  `ContextPortsModule` keeps its binding for the other contexts, because a module cannot export one
  provider of a module it imports. `GetSystemModuleQuery` holds the installed check of play's old
  `loadInstalledSystem`, with the same text, as `SystemModuleNotInstalledError`. The value object
  `ModuleRef` names a module `<id>@<version>`, the registry's key and the errors' text;
  `ModuleDiagnostic` was domain data already. module-check dispatches `CheckModulesQuery` from an
  application context that imports `CqrsModule.forRoot()` (7.7); `ModuleCheckRunner` is gone, and
  `checkInstalledModules` left the public API.
- **The facade's reads return promises.** A query answers asynchronously, so
  `SessionHandle.searchRules`, `getAudit` and `explainTurn` and `Storywarden.listSystems` return
  promises, which the TUI's `/rules`, `/audit`, `/explain-turn`, `/systems` and the system step of
  `/campaign create` await. `createCampaign` still checks the installed systems through the
  registry. The startup step dispatches `IndexRulesPackCommand`, so `SessionStartup.run` and the
  MCP server's `SessionTools.open` became asynchronous (SW-95 had made `LiveSessionSetups.setUp`
  and `LiveSessions.open` so); each still finishes before a tool is served or a turn played.
- **Concurrency (7.7).** No handler awaits before its write: the lookup searches and appends in one
  synchronous segment, and each turn command is one repository call with its own transaction.
- **`CqrsModule` in module specs.** `RulesTools` injects the buses, so each module spec that
  compiles `RulesModule` (through `CharactersModule`) imports `CqrsModule.forRoot()`, and the TUI's
  and the MCP server's module specs call `init()`, as an application context does, so the handlers
  register.
- **Unchanged:** the `tools/list` snapshot, the tool order (57 and 56), every tool output and error
  text, the golden session and `module:check`'s output.
- **Specs.** Across the workspace the lines with `it(` went from 1287 to 1319 and `expect(` from
  3262 to 3337, counted on `main` with SW-93 and SW-95.

### How SW-94 applied it

Characters on CQRS, in three pull requests: the runtime state of a subject (resources, effects and
recoveries) first, then the characters themselves (sheets, creation, import, export, reload and
reconciliation), then owned collections and encounter entities. The first, by 7.7:

- **One aggregate per runtime subject, not per character.** `RuntimeSubjectState`
  (`domain/runtime-subject-state.ts`) holds the resources and the active effects of one subject, a
  character or an encounter entity, with `SubjectResource` and `AppliedEffect` as its entities. The
  issue named it `CharacterState`, but encounter entities hold resources and effects too, and the
  rules span one subject: an exclusive slot is unique among its active effects, and a recovery
  changes its resources and then removes its effects. It is not part of a `Character` aggregate: a
  sheet reload and a spend never need each other's invariants.
- **Value objects** carry the rules the services held: `ResourcePool` (spend within the pool,
  restore up to the maximum, set within the range), `ResourceAmount`, `ReasonCode`,
  `EffectDuration` (the kinds of duration, the countdown against an `ExpiryContext`, which updates a
  definition accepts), `ExpiryTargets` (an expiry's ids trimmed and deduplicated, no update twice,
  none both ended and counted down), `RecoveryContext` (the requirements of a recovery) and
  `RuntimeSubject` (the subject's `kind:id`). `RuntimeStateDefinitions` finds the pinned module's
  definitions, with the `Unknown … definition` errors. Nine error classes keep every text.
- **State is stored; events say what to write.** The aggregate applies `ResourceStateChangedEvent`,
  `EffectAppliedEvent`, `EffectEndedEvent` (superseded, removed or expired),
  `EffectDurationChangedEvent` and `RecoveryAppliedEvent`. The issue's `EffectStateChangedEvent`
  became the three effect events, because an application, an ending and a countdown each carry
  what their own write needs. `RecoveryAppliedEvent` changes nothing and writes nothing; its changes
  are events of their own. `DrizzleRuntimeSubjectStateRepository` saves the aggregate by writing
  one statement per uncommitted event, in order, through the two tables' adapters. So the
  statements are the old ones in the old order (a superseded effect leaves its slot before the new
  one takes it, which the unique index needs), a restore by a recovery that adds
  nothing writes nothing, and an effect no rule touches keeps its stored duration text. An effect's
  duration is parsed only when a rule reads it, as before. The handler commits the events after
  its transaction. The tables' row ports stay: the queries and the lookups by effect id read
  through them, and until the second pull request moves reconciliation onto the aggregate,
  `CharacterStateProjectionService` still writes resource rows through
  `RuntimeSubjectResourceRepository.upsert`.
- **Commands and queries.** The resource, effect and recovery tools dispatch `SpendResourceCommand`,
  `RestoreResourceCommand`, `SetResourceValueCommand`, `ApplyEffectCommand`,
  `RemoveEffectCommand`, `ExpireEffectsCommand` and `ApplyRecoveryCommand`, and
  `GetRuntimeStateQuery` and `EvaluateEffectExpiryQuery`. Each handler checks the scope, runs the
  rules and writes in one synchronous segment, in the old order of checks, inside a transaction
  of its own where the tool opened one before. `ResourceStateService` and `EffectStateService`
  are gone.
- **Combat's two entry points stay.** `CharacterEffectExpiry` and `RecoveryStateService` keep their
  methods and run on the aggregate inside combat's transaction; their `expire` and `recover` also
  hand back the saved states, which the expire and recovery commands commit. Through combat they
  publish nothing, because combat's transaction is still open (7.7, step 3), and combat's own
  events record the progression that caused the change.
- **One intended change.** `apply_effect` and `apply_recovery` read the turn at the append, as 7.7
  asks, instead of before the scope check, so a refused application with a corrupt turn context
  file reports its own error; the handler specs pin that a refused command never reads the turn,
  and the MCP server's corrupt turn context spec that a refused `apply_effect` reports its own
  error and one that applies fails at the append and writes nothing, as `resolve_check` does.
- **One difference in statement order.** An `expire_effects` call whose effects belong to several
  subjects writes each subject's statements together, in the order the call first names the
  subject; the rows, the result and the `effects_expired` entry are unchanged.
- **The module example harness** dispatches the resource, effect and recovery commands with the
  example's session, as it does the check commands since SW-91: those examples now also write their
  audit entries, and a character outside the example's campaign is refused as the tools refuse it.
  Every example's result is unchanged.
- **Specs.** The services' behaviour specs run through the buses (`resource-commands.spec.ts`,
  `effect-commands.spec.ts`; the expiry rules through `CharacterEffectExpiry`), with
  `openRuntimeStateSpec` and `openRuntimeState` from characters' `testing/`. The tool specs run the
  tools on those handlers with their assertions, and check the dispatched commands. The module
  specs of the libraries that import `CharactersModule` import `CqrsModule.forRoot()`. Before the
  services went, a throwaway harness made the same 57 tool calls (29 of them refused) on `main` and
  on this branch, on a copy of `reference-adventure` with an effect that rejects its slot and two
  more recoveries, and compared every result, every error text, the 32 event log rows and every
  resource and effect row: equal. Only the errors' classes differ, as in SW-91. Across the
  workspace the lines with `it(` went from 1552 to 1600 and `expect(` from 3337 to 3498, on top of
  SW-93, SW-95 and SW-96.

The second, by 7.7:

- **A `Character` aggregate, stored as it stands.** `Character` (`domain/character.ts`) holds a
  character's module sheet, its sheet version and its derived cache. `create` starts a player
  character at sheet version 1 (`CharacterCreatedEvent`, completed from a draft or imported),
  `reloadSheet` takes the next sheet version (`CharacterSheetReloadedEvent`), and
  `refreshDerivedCache` keeps the version (`CharacterDerivedCacheRefreshedEvent`). `create` and
  `restore` build its first state; after that, it changes only in the handlers of the reload and
  refresh events. The table holds the whole sheet, so `CharacterRepository` saves the aggregate as
  it stands (`toRecord()`, a copy), at the points the service saved it, and the derived-state document is still written through
  `AdvancementDerivedStateService.upsert`: the statements and their order are the old ones.
- **Reconciliation moved onto `RuntimeSubjectState`.** `reconcile(definitions, sheet, trigger)`
  refuses a state that holds resources or active effects the module no longer defines
  (`UnreconcilableStateError`, with the old texts), works out every defined resource
  (`domain/state-reconciliation.ts`), and applies one `ResourceReconciledEvent` per defined
  resource, which the repository writes as the upsert it was, and then
  `CharacterStateReconciledEvent`, which writes nothing. `CharacterStateProjectionService.project`
  loads the state, reconciles and saves it inside the caller's transaction, and hands it back for
  the caller to commit; the resource row port no longer writes.
- **Commands and a query.** Play's `CharacterHandles`, `SessionStartup` and the character tools
  dispatch `ImportCharacterCommand`, `StartCharacterDraftCommand`, `AnswerCreationStepCommand`,
  `CreateCharacterCommand`, `ExportCharacterCommand`, `ReloadCharacterCommand` and
  `ReconcileCharactersCommand`, and ask `ListCharactersQuery` (all characters, or the playable
  ones). Each writing handler runs, in one transaction, the write (`NewCharacters`,
  `CampaignSheets`), its audit entry and the reconciliation's `character_state_reconciled` when
  there is a session, and commits the character's and the state's events after it. The export
  and reload commands carry `requestedBy` (`'player'` or `'gm'`): the GM's tools never logged
  `character_exported` or `character_reloaded`, the player's commands did, and both still do so.
  `CharacterService` (with `listSummaries`, which only specs called; `ListCharactersQuery` reads the
  stored summaries), `CharacterCreationService` and `rebuildCharacterDerivedStateIfStale` left the
  public API; a character outside the campaign is `CharacterNotFoundError`, with the old text,
  which stays inside the library.
- **The creation rules are domain.** `CharacterCreation` (`domain/character-creation.ts`, the old
  service's rules) opens a draft, takes an option or a freeform value at its current step, and
  `answer` takes the option a selection names or, at a step without options, the selection itself,
  which play did by catching `CreationStepHasNoOptionsError`. `CreationStepError` keeps the texts.
  The start command awaits the draft agent's suggestion before its synchronous segment (7.7), and
  drafts stay unsaved: the campaign's handle keeps its active draft, as before.
- **The startup repair is a command.** `SessionStartup` dispatches `IndexRulesPackCommand` and then
  `ReconcileCharactersCommand`. For each character, in one transaction, it compiles a stale
  derived state again (`compileStaleDerivedState`, which writes nothing), refreshes the
  `Character`'s derived cache and saves the character and then the compiled state, the old
  statements in the old order; it reconciles the character's state and logs only the
  reconciliations that changed something. Then it publishes each character's events with its
  state's.
- **SW-56's item.** The transaction, audit entry and reconciliation sequence that play's
  `character-persistence.ts` repeated for import, creation and reload now lives once in each
  handler; the file is gone and `CharacterHandles` only dispatches.
- **One intended change.** The `CampaignCharacters` handle's `list`, `hasPlayableCharacter`,
  `importTemplate`, `exportFirst` and `reloadFirst` return promises, as the campaign and session
  handles' operations did once they dispatched (SW-95, SW-96); the TUI and the specs await them.
- **The owned item and power tools publish nothing yet.** They refresh a character's projection
  through `CharacterProjections.refresh` inside their own transaction, which hands back the saved
  aggregates; the third pull request turns those tools into commands that commit them.
- **Specs.** The character service's behaviour specs run through the commands on `CharactersModule`
  over the bundled modules (`bundled-systems/characters/character-commands.spec.ts`, every
  assertion kept), and `character-commands.audit.spec.ts` pins each command's audit entries and
  published events, and that a refused command writes and publishes nothing. The domain has specs
  of its own (`character.spec.ts`, `character-creation.spec.ts`,
  `runtime-subject-state.reconcile.spec.ts`). `openRuntimeState` became `openCharacters`
  (`testing/characters-fixture.ts`), since it opens the character handlers too, and
  `ModuleCharacterCreation` runs the creation rules over a module's files for game-systems' specs.
  A throwaway harness ran the same calls on `main` and on this branch: the facade's character
  operations on an empty and a filled campaign, a draft with a refused option, export and reload
  with an edited, a broken and an invalid sheet, the startup repair over a missing and an
  over-the-maximum resource, the GM's list, export and reload with refusals, and an owned item
  grant; every result, every error text, the 13 event log rows and every table were equal, and
  only the errors' classes differ. The lines with `it(` went from 1651 to 1675 and `expect(` from
  3649 to 3716, on top of SW-92.

The third, by 7.7:

- **`OwnedCollection`, one aggregate per character, not part of `Character`.** The issue asked to
  decide. A character's items and prepared powers share their rules (an item moves only where the
  module allows, only a granted power is prepared, and a reconciliation after a sheet reload moves
  illegal assignments back to carried and unprepares what is no longer granted or legal), and none
  of them needs the sheet's invariants, nor the sheet theirs: a reload changes both in one
  transaction, which the reload command holds. So `OwnedCollection` (`domain/owned-collection.ts`)
  holds the `OwnedItem` entities and the prepared power refs, `ItemLocation`
  (`domain/value-objects/item-location.ts`) the rule that a carried item keeps no assignment key,
  and `PackRef` (`domain/value-objects/pack-ref.ts`) the pack entry an item is of or a power names,
  equal when kind and id match, the value object the issue asked for in `PackScopedRef`'s place.
  The shared kernel's `PackScopedRef` stays the plain type that events, rows and tool schemas
  carry (`toData`), because a class there would cross every context's boundary.
  Its events are `OwnedItemGrantedEvent`, `OwnedItemLocationChangedEvent`, `PowerPreparedEvent`,
  `PowerUnpreparedEvent` and `OwnedCollectionReconciledEvent`; `DrizzleOwnedCollectionRepository`
  saves it by writing one statement per event through the two tables' adapters, the statements
  the service wrote before, in its order. The legality rules stay with the module's lookup:
  `OwnedCollectionLegality` judges each move and preparation, and the aggregate takes its verdict
  as a callback. The item and prepared power row ports stay the read side.
- **`OwnedCollections` instead of `OwnedRuntimeCollectionsService`.** Each change (grant, move,
  prepare, unprepare, reconcile) loads the collection, runs the aggregate's rule, saves it and hands
  it back with the stored rows, inside the caller's transaction: the owned item and power commands,
  a new character's seeding and a sheet reload, which publish its events after the commit. It
  reads the stored row back after a write, so a change reads a little more than before; the writes
  are unchanged. The legality lookup still judges a reconciliation's stored rows.
- **Commands and queries for the owned item, power and encounter entity tools.**
  `GrantOwnedItemCommand`, `SetOwnedItemLocationCommand`, `PreparePowerCommand` and
  `UnpreparePowerCommand` run through `CollectionChanges` (`application/commands/`): the change
  and its audit entry, then the refresh of the character's projection and its recorded
  reconciliation, in one transaction, then the events of the collection, the character and its
  state. So the owned item and power tools publish events now, which the second pull request left
  for this one. `list_owned_items` and `list_power_state` ask `ListOwnedItemsQuery` and
  `GetPowerStateQuery`. The character commands also publish the collections a seeding or a reload
  saved, between the character's events and its state's.
- **`EncounterEntity`.** `domain/encounter-entity.ts` holds an entity's blueprint, name, side,
  module state and status; `instantiate` and `remove` apply `EncounterEntityInstantiatedEvent` and
  `EncounterEntityRemovedEvent`, and `EncounterEntityRepository` gained `load` and `save`.
  `InstantiateEncounterEntityCommand` resolves the blueprint, saves the entity, seeds its state
  when a seeder is bound and logs it; `RemoveEncounterEntityCommand` removes its combatants
  through combat's port, discards its runtime state (`RuntimeSubjectState.discard`,
  `RuntimeSubjectStateDiscardedEvent`, the two deletes of before) and marks it removed, in the old
  order. A removed entity can still be removed again, as before. `EntityInstantiationService` is
  gone.
- **Errors.** `OwnedItemNotFoundError`, `InvalidOwnedCollectionChangeError` and
  `EncounterEntityNotFoundError` keep the old texts.
- **Specs.** The collection service's spec runs on `OwnedCollections` with its assertions
  (`owned-collections.spec.ts`), the entity service's on the commands
  (`encounter-entity-commands.spec.ts`), and `owned-collection-commands.spec.ts` pins the order of
  the published events, that a refused change writes, logs and publishes nothing, and that a
  failed refresh rolls the change back. The tool specs spy on the handlers; the domain has
  `owned-collection.spec.ts`, `item-location.spec.ts`, `encounter-entity.spec.ts` and a discard
  case. A throwaway harness ran the same calls on `main` and on this branch over `dnd5e-basic`: a
  seeded cleric's items and powers, grants, moves (with and without a key, and of an unknown item),
  refused owners, preparations (twice, and of a power not granted), unpreparations (twice), and
  instantiations and removals of encounter entities (twice, and of an unknown one); every result,
  every error text, the 23 event log rows and every table were equal, apart from the order of two
  items created in the same second, which their random ids decide on either branch. Its reload
  was refused by the sheet's schema on both branches, so a reload's collection reconciliation
  rests on the bundled spec that kept its assertions and on the review's own comparison. Removing
  an encounter entity now parses its state rows before the deletes, so a corrupt row fails the
  removal where the two deletes went through before.
  The lines with `it(` went from 1702 to 1726 and `expect(` from 3781 to 3861, on top of SW-97.

### How SW-97 applied it

Play on CQRS, by 7.6 and 7.7. Where it forced a choice the sections above leave open, or had to
deviate:

- **Play's own commands are its flows.** Play owns no state, so it has no aggregate; its commands
  are the flows it orchestrates across the contexts: `OpenLiveSessionCommand` (ensure the campaign
  and the session, drain the pending influences, run the startup step, open the GM),
  `NarrateOpeningCommand`, `PlayTurnCommand`, `WrapUpSessionCommand` (the wrap-up narration, then
  campaigns' `EndSessionCommand`) and `DraftCampaignCommand` (the draft agent, campaigns'
  `WriteCampaignDraftCommand`, then `campaign_drafted`), and its queries `ExplainTurnQuery`,
  `GetRuntimeResourcesQuery`, `GetTurnContextQuery` and `GetLifecycleContextQuery`. The issue also
  named `CreateCampaignCommand`, `StartSessionCommand`, `ListSystemsQuery`, `ListCampaignsQuery` and
  `OwnerAuditQuery`; their contexts have them since SW-95 and SW-96, and a play command of the same
  name that only forwarded would add nothing, so the facade dispatches those directly. Resuming a
  campaign and starting its session stay the facade's composition of dispatches (`GetCampaignQuery`,
  `GetSystemModuleQuery`, campaigns' `StartSessionCommand`, `OpenLiveSessionCommand`,
  `NarrateOpeningCommand`, and `EndSessionCommand` when the opening fails), because their result is
  a handle, which is the facade's, not a command's. `ImportCharacterCommand` is characters' (SW-94).
  Play publishes no domain events: nothing reacts to them (7.5), and audit's turn commands publish
  none either.
- **The GM turn flow** is `PlayTurnHandler` (7.6), in today's order and with today's failure
  semantics: the session's recap, the runtime resources, `StartTurnCommand`, `player_input`, the
  turn made active, `GetTurnContextQuery`, the GM, `gm_response`, `RecordGmResponseCommand`,
  narrative's `FinalizeNarrativeInfluencesCommand`, campaigns' `UpdateRecapCommand` and
  `CompleteTurnCommand`; a failure runs `FailTurnCommand` as best-effort cleanup and rethrows, and a
  turn without a response runs `DiscardNarrativeInfluencesCommand`. Its awaits are the flow's own
  steps; each write is a command that loads and writes in one synchronous segment, or an audit
  append, and the flow carries across its awaits only the ids its own writes returned (7.7).
- **The live session's runtime.** A live session's GM (one agent session for all its turns) and
  the GM turn in progress live in memory only. `LiveSessionRuntimes` keeps them in a `WeakMap`
  keyed by the `SessionContext` value `OpenLiveSessionCommand` returns, whose `turn` reads the
  runtime, and every command of the live session carries that value; `PlayTurnHandler` begins and
  ends the turn through it (`beginTurn`, `endTurn`). So the commands carry only the session and
  the request (5.2), two handles of one session keep their own GM as before, and a runtime goes
  with the last handle that holds its session value. The contract is the value's identity: a copy
  of it (`{ ...session }`) is no live session and fails with `No live session is open for session
<id>`; an opaque live session reference can replace the value later. Everything else the flows
  read, the campaign's play mode included, comes from the contexts' queries, so drafting a campaign
  reads no runtime.
- **SW-93's and SW-95's hand-overs.** The pending influences are narrative's
  `FinalizeNarrativeInfluencesCommand`, `DrainNarrativeInfluencesCommand` and
  `DiscardNarrativeInfluencesCommand`, whose handlers share `NarrativeInfluenceService`, which left
  narrative's public API. Play's reads go through queries: the session through campaigns' new
  `GetSessionQuery` (a session the reader names must exist, so a missing one fails with
  `SessionNotFoundError`, the `Missing session: <id>` text play and the MCP server threw), the scene
  through `GetSceneStateQuery`, the active policy through `GetActivePolicyQuery`, and the GM
  context's rules through rules' new `SearchRulesQuery`, which takes the pack from the pin (SW-39)
  and logs nothing, so play no longer computes a pack id. The recap rule (the last twelve lines)
  moved from play's call of `appendRecap` into the `Recap` value object, which the `Session`
  aggregate applies in `recordExchange` with `RecapUpdatedEvent`. The MCP server's `SessionTools`
  checks the campaign and the session through `GetCampaignQuery` and `GetSessionQuery`, so
  `McpServerModule` no longer imports `CampaignsModule`. The party comes from characters'
  `ListCharactersQuery` (SW-94) and the play mode from `GetCampaignQuery`; only the event log's
  reads (the recent dialogue, the checkpoint labels) stay on `EventLogRepository`, the port every
  context writes.
- **The studio.** `LocalStudios` is gone: `DraftCampaignHandler` runs the draft agent and
  dispatches `WriteCampaignDraftCommand` with the campaign to promote to, as before. Its
  `autoPromote` option, which no caller turned off, went with it, and so did the studio's
  `EnsureCampaignCommand` at session opening, a second ensure of the campaign the opening had just
  ensured, whose campaign insert (`ON CONFLICT DO NOTHING`) and policy seed (`INSERT OR IGNORE`)
  skipped the existing rows.
- **The facade's API is unchanged**: the `Storywarden` facade, `CampaignOnboarding` and
  `SessionHandle` keep their types, so the TUI does not change. `createCampaign` checks the
  installed systems through `ListInstalledSystemsQuery`.
- **Behaviour changes, in paths no caller reaches:**
  1. The recap takes a turn's exchange as the recap is when the turn ends, not as it was when the
     turn began; only two turns of one session at once can tell them apart.
  2. A live session opened on an existing campaign plays in the campaign's play mode, which the GM
     context and the draft agent read from the campaign at each call. Before, they took the
     `playMode` option or `solo` while the handle showed the campaign's; only `createLiveSession`
     in specs passes the option, and only for a new campaign. `open-live-session.handler.spec.ts`
     pins it for an option of another play mode and for none.
  3. Ending a session whose row is gone fails with `Missing session: <id>` instead of resolving
     `wrap_up_failed` with that message; sessions are never deleted.
     `wrap-up-session.handler.spec.ts` pins it.
- **Proof.** A throwaway spec played a session through `createLiveSession` on `main` and on this
  branch: the opening, a turn whose GM updates the scene, registers a ref, opens a thread, records a
  pending influence and makes a refused check, a failed turn, a checkpoint, a rules search, a
  campaign draft, a policy version drafted and activated, a turn under it, the turn's explanation,
  the audit and two ends. Every result, every GM input (so every context packet), and every row of
  the event log, turns, sessions, explanations, pending influences, canon, policy versions, threads
  and refs were equal, with ids, timestamps and the data directory normalized.
- **Unchanged:** the `tools/list` snapshot, the tool order (57 and 56), the golden session, the
  corrupt turn context spec, every error text, event payload and event order.
- **Specs.** play's `testing/` has `openLiveSessionContext`, a live session opened through its
  command on a context of its own, for the handler specs: `play-turn.handler.spec.ts` (the order of
  the writes, the turn active only while the GM runs, a failed GM, a failed finalization after the
  response, a session value no live session opened), `open-live-session.handler.spec.ts` (the
  play mode), `wrap-up-session.handler.spec.ts`, `narrate-opening.handler.spec.ts`,
  `draft-campaign.handler.spec.ts` (with a type-level check that the facade's draft result has every
  field of the written draft, from SW-56), `get-turn-context.handler.spec.ts` (the rules section,
  which no spec covered) and `explain-turn.handler.spec.ts` (a campaign without a row, from SW-56).
  campaigns, narrative and rules have specs for their new commands, queries and value object. The
  live session's behaviour specs pass unchanged. Across the workspace, on top of SW-94's second
  pull request, the lines with `it(` went from 1675 to 1702 and `expect(` from 3716 to 3781.

### Where this spec adds to the spike

- **The e2e target in CI.** The spike's workflow lists `lint typecheck test build check-modules`;
  this spec adds `e2e`, because the golden session and the MCP stdio test live in
  `apps/mcp-server-e2e` under the Nx convention's `e2e` target (9.3) and must run on every pull
  request.
- **A module spec per library**, on top of the spike's one bootstrap spec per app (4.3): a
  library's own spec fails closer to the mistake, and phase 2 converts libraries one at a time.
- **Who computes the systems root.** The spike says it comes from configuration; this spec says
  each app computes it from its bundle and specs get it from game-systems' testing entry point, so
  no library computes a path from its own source file.

Nothing here contradicts the spike.
