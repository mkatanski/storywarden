# Architecture: NestJS on Nx

This document describes how Storywarden's code is organised: an Nx workspace of NestJS apps and
bounded-context libraries, the layers inside a library, the Nest modules and their ports, how the
campaign and the session reach each call, the GM's tools, commands, queries and aggregates,
persistence on Drizzle, the tests and the toolchain. It describes the code as it is. A change that
breaks one of its rules updates it in the same pull request.

- `CLAUDE.md` (with `AGENTS.md`, a symlink to it) and the `storywarden-architecture` skill in
  `.claude/skills/` summarise it for contributors. The `nestjs` and `nx` skills hold the framework
  facts.
- [`overview.md`](overview.md) describes the runtime: the GM, the tool bridge, the system modules
  and how a turn flows. [`invariants.md`](invariants.md) lists the product rules the code keeps.
- [`docs/history/architecture/`](../history/architecture/) records how the code got here: the toolchain spike
  ([`2026-11-nestjs-nx-spike.md`](../history/architecture/2026-11-nestjs-nx-spike.md)), whose sections the
  toolchain decisions below cite as "spike, section N", and the record of how the code moved to
  Nx, NestJS, Drizzle and CQRS ([`2026-11-nestjs-nx-migration.md`](../history/architecture/2026-11-nestjs-nx-migration.md)).

## Contents

1. Nx layout
2. Context map
3. Names
4. NestJS modules
5. Run-time context
6. MCP tools
7. CQRS and the domain model
8. Transactions and persistence
9. Tests
10. Toolchain

---

## 1. Nx layout

### 1.1 Workspace tree

```
apps/
  tui/                  the player's terminal app (ink) on a Nest application context
  mcp-server/           the MCP stdio server: play's host tools and the session tools for a client
  mcp-server-e2e/       end-to-end specs: the golden session, MCP stdio and the tools/list snapshot
  module-check/         the module authoring CLI (a Nest application context, arguments by parseArgs)
libs/
  audit/  rules/  characters/  combat/  checks/  campaigns/  narrative/  game-systems/  play/
    src/
      domain/             aggregates, entities, value objects, domain events, read models, errors,
                          types and schemas, stateless domain rules
      application/        commands, queries and their handlers, ports (abstract classes), and the
                          services that several handlers or another context share
      infrastructure/     Drizzle repositories (persistence/), file loaders, other adapters
      presenters/mcp/     <area>.tools.ts and dto/: the GM's tools are this library's controllers;
                          play's holds its host tools and their registries (6.5)
      testing/            fakes, seeds and fixtures for specs (entry point @storywarden/<lib>/testing)
      bundled-systems/    game-systems only: specs that need a loaded system module (2.2)
      <context>.module.ts the library's one Nest module
      index.ts            the public API: re-exports only
  core/                   config, database, ai, filesystem, mcp (one library, several entry points)
  shared/                 domain (shared kernel and domain bases), util, testing
  plugins/srd5e-v1/       the advancement provider of the 5e SRD modules
systems/                  versioned game system modules (content)
tools/architecture/       specs that pin the workspace rules (tags, layer rule, local lint rule)
                          and keep forbidden terms out of the tree
tools/build/              the rolldown config of every app with its third-party notices, and the
                          Vitest config of every project
eslint/                   layers.mjs (the layer rule) and the local rule no-type-import-injection
drizzle.config.ts         drizzle-kit's view of the schema and the migrations folder (8.3)
```

There is no top-level `src/` or `tests/` folder: specs sit next to their subjects (9.1).

Not every library has all four layers, and five keep a layout of their own:

- `audit` has no `presenters/`: it has no tools of its own.
- `libs/core/src/` has one folder per entry point (`config/`, `database/`, `ai/`, `ai-providers/`,
  `filesystem/`, `mcp/`, `testing/`), and `libs/shared/src/` has `domain/`, `util/` and
  `testing/`. Neither is a bounded context, so neither has the layer folders.
- `libs/plugins/srd5e-v1/src/` is flat: one provider and its data.
- `libs/game-systems/src/bundled-systems/` holds only specs (2.2).
- `libs/play/src/ai-providers/` holds only the `index.ts` of play's `/ai-providers` entry point,
  which re-exports core's `AiModule` for the TUI (1.4).

### 1.2 Projects

| Project folder           | Nx project name                | Tags                                 | Entry points (import paths)                                                                        |
| ------------------------ | ------------------------------ | ------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `apps/tui`               | `@storywarden/tui`             | `scope:tui`, `type:app`              | none                                                                                               |
| `apps/mcp-server`        | `@storywarden/mcp-server`      | `scope:mcp-server`, `type:app`       | none                                                                                               |
| `apps/mcp-server-e2e`    | `@storywarden/mcp-server-e2e`  | `scope:mcp-server`, `type:e2e`       | none                                                                                               |
| `apps/module-check`      | `@storywarden/module-check`    | `scope:module-check`, `type:app`     | none                                                                                               |
| `libs/audit`             | `@storywarden/audit`           | `scope:audit`, `type:feature`        | `@storywarden/audit`, `@storywarden/audit/testing`                                                 |
| `libs/rules`             | `@storywarden/rules`           | `scope:rules`, `type:feature`        | `@storywarden/rules`, `/testing`                                                                   |
| `libs/characters`        | `@storywarden/characters`      | `scope:characters`, `type:feature`   | `@storywarden/characters`, `/testing`                                                              |
| `libs/combat`            | `@storywarden/combat`          | `scope:combat`, `type:feature`       | `@storywarden/combat`, `/testing`                                                                  |
| `libs/checks`            | `@storywarden/checks`          | `scope:checks`, `type:feature`       | `@storywarden/checks`, `/testing`                                                                  |
| `libs/campaigns`         | `@storywarden/campaigns`       | `scope:campaigns`, `type:feature`    | `@storywarden/campaigns`, `/testing`                                                               |
| `libs/narrative`         | `@storywarden/narrative`       | `scope:narrative`, `type:feature`    | `@storywarden/narrative`, `/testing`                                                               |
| `libs/game-systems`      | `@storywarden/game-systems`    | `scope:game-systems`, `type:feature` | `@storywarden/game-systems`, `/testing`                                                            |
| `libs/play`              | `@storywarden/play`            | `scope:play`, `type:feature`         | `@storywarden/play`, `/ai-providers`, `/testing`                                                   |
| `libs/core`              | `@storywarden/core`            | `scope:core`, `type:core`            | `@storywarden/core/config`, `/database`, `/ai`, `/ai-providers`, `/filesystem`, `/mcp`, `/testing` |
| `libs/shared`            | `@storywarden/shared`          | `scope:shared`, `type:shared`        | `@storywarden/shared/domain`, `/process`, `/util`, `/testing`                                      |
| `libs/plugins/srd5e-v1`  | `@storywarden/plugin-srd5e-v1` | `scope:plugins`, `type:plugin`       | `@storywarden/plugin-srd5e-v1`                                                                     |
| `tools/architecture`     | `@storywarden/architecture`    | `scope:tooling`, `type:tooling`      | none                                                                                               |
| `.` (the workspace root) | `storywarden`                  | `scope:tooling`, `type:tooling`      | none                                                                                               |

Rules for names and paths:

- Every import between projects uses an `@storywarden/...` path. Imports inside a project are
  relative and carry no `.js` suffix (`./combat-changes`, not `./combat-changes.js`).
- An import path names a project's entry point, never a file inside it: `@storywarden/combat`,
  never `@storywarden/combat/src/application/commands/start-combat.command`. Nothing imports an app
  or an e2e project; they have no entry points. The `exports` maps leave any other path unresolved
  for `tsc`, and lint rejects it: `@nx/enforce-module-boundaries` skips an import it cannot resolve
  to a project, so `eslint/layers.mjs` allows `@storywarden/*` imports only of the entry points the
  projects' `package.json` files export.
- `core` and `shared` are one project each with several entry points, because their parts are
  small and change together; a context library has one main entry point. Each entry point is an
  `index.ts` in its folder (`libs/core/src/database/index.ts`), which only re-exports.
- A package name has at most one `/`, so the plugin is `@storywarden/plugin-srd5e-v1`, not
  `@storywarden/plugins/srd5e-v1`. A second plugin is a sibling folder under `libs/plugins/`.
- Nx project names equal the import paths (Nx 24 names a project after its `package.json` name),
  so commands read `nx test @storywarden/combat`.
- The workspace root is the project `storywarden`, the npm package's name. It lints the tooling
  (`tools/build/`, `eslint/`, the config files), type-checks `tools/build/` and the config files
  that `tsconfig.tools.json` includes, and runs the specs of `tools/build/`. It imports no
  project, and carries the tooling tags so that every project has one `scope:` and one `type:` tag.

The import paths resolve through the TS solution setup Nx 24 generates (section 10): npm
workspaces, TypeScript project references kept current by `nx sync`, and one `package.json` per
project whose `exports` map each entry point to its source (`"."` → `./src/index.ts`,
`"./testing"` → `./src/testing/index.ts`, `"./database"` → `./src/database/index.ts`). Libraries
are not buildable: each app bundles the libraries it imports from source.

### 1.3 Granularity: one library per bounded context

Decision: **one Nx library per bounded context, with the four layers as folders inside it.** Not
one library per layer.

Why:

- One feature stays in one folder, which is the main readability goal of the layout.
- Four libraries per context would mean about 40 projects, each with its own `package.json`,
  tsconfig files and lint target, and imports between the layers of one context would go through
  public entry points. The layer split is a rule about folders, not about deployable units.
- A library per layer only buys enforcement, and section 1.6 gets the same enforcement with one
  lint rule.

Example: combat's command handlers and its Drizzle repositories both live in `libs/combat`
(`src/application/commands/start-combat.handler.ts`,
`src/infrastructure/persistence/drizzle-combat-session.repository.ts`), and a handler reaches a
repository through its port in `src/application/ports/`.

### 1.4 Tags and dependency constraints

Every project has exactly one `scope:` tag and one `type:` tag. The `depConstraints` of
`@nx/enforce-module-boundaries` in `eslint.config.mjs` say which tags may depend on which; that
file is the source, and `tools/architecture/src/module-boundaries.spec.ts` pins it (9.5).

By kind (`type:`):

| A project of type | May depend on                                             |
| ----------------- | --------------------------------------------------------- |
| `type:app`        | `type:feature`, `type:core`, `type:shared`                |
| `type:e2e`        | `type:feature`, `type:core`, `type:shared`                |
| `type:feature`    | `type:feature`, `type:core`, `type:shared`, `type:plugin` |
| `type:plugin`     | `type:feature`, `type:shared`                             |
| `type:core`       | `type:core`, `type:shared`                                |
| `type:shared`     | `type:shared`                                             |
| `type:tooling`    | nothing                                                   |

By scope (`scope:`; every context may also depend on `scope:core` and `scope:shared`, except
where the table says otherwise):

| A project of scope   | May depend on                                                                                         |
| -------------------- | ----------------------------------------------------------------------------------------------------- |
| `scope:audit`        | core and shared only                                                                                  |
| `scope:rules`        | `scope:audit`                                                                                         |
| `scope:characters`   | `scope:audit`, `scope:rules`                                                                          |
| `scope:combat`       | `scope:characters`, `scope:audit`                                                                     |
| `scope:checks`       | `scope:characters`, `scope:audit`                                                                     |
| `scope:campaigns`    | `scope:characters`, `scope:audit`                                                                     |
| `scope:narrative`    | `scope:characters`, `scope:audit`, `scope:campaigns`                                                  |
| `scope:game-systems` | `scope:characters`, `scope:combat`, `scope:checks`, `scope:narrative`, `scope:rules`, `scope:plugins` |
| `scope:play`         | every `type:feature`                                                                                  |
| `scope:plugins`      | `scope:characters`, `scope:rules`, `scope:shared` (not core)                                          |
| `scope:core`         | `scope:shared` only                                                                                   |
| `scope:shared`       | nothing                                                                                               |
| `scope:tooling`      | nothing                                                                                               |
| `scope:tui`          | `scope:play`, `scope:shared` (not core)                                                               |
| `scope:mcp-server`   | every `type:feature`                                                                                  |
| `scope:module-check` | `scope:game-systems`                                                                                  |

The contexts form one acyclic chain: `audit` ← `rules` ← `characters` ← {`combat`, `checks`,
`campaigns`} ← `narrative` ← `game-systems` ← `play`.

What the edges are for:

- Every context below game-systems appends to audit's event log (2.2), so each of them depends
  on `audit`. `rules` and `checks` log their lookups and resolutions.
- `characters` reads encounter blueprints from the rules pack's compendium, so it depends on
  `rules`.
- `combat`, `checks` and `campaigns` work on runtime subjects (characters and encounter entities),
  so they depend on `characters`. `narrative` resolves refs against campaigns and characters.
- `game-systems` loads modules whose sections each context defines, so it depends on every context
  that owns a section's shape, and it alone imports a plugin (2.4).
- `play` composes every context; the TUI imports only `play` and `shared`; module-check imports
  only `game-systems`; the MCP server, the root of its own process, imports `play`. Where the TUI
  needs something of core, play re-exports it: `bundledSystemsRoot` from its main entry point, and
  `AiModule` from `@storywarden/play/ai-providers`, an entry point of its own, so that the MCP
  server, which imports play's main entry point, bundles no provider SDK (4.1).

A new edge is one tag in one constraint and must keep the graph acyclic;
`@nx/enforce-module-boundaries` reports a cycle with the file chain.

Spec files count: Nx builds the project graph from every file in a project, specs and `testing/`
included, so a spec may not import a project its own project may not depend on. A spec in a
library below campaigns that needs campaign and session rows writes them with core's
`seedCampaign` and `seedSession` (9.2) instead of importing campaigns, and one below combat that
needs an encounter row writes it with `seedEncounter`.

### 1.5 The shared kernel

`@storywarden/shared/domain` holds what several contexts' domains use as their common language:

| File (in `libs/shared/src/domain/`)                                                | Holds                                                                  |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `visibility.ts`                                                                    | `Visibility` and `mostRestrictiveVisibility`                           |
| `runtime-subject.ts`                                                               | `RuntimeSubjectRef` and its schema                                     |
| `pack-scoped-ref.ts`                                                               | `PackScopedRef` and `packScopedRefSchema`                              |
| `locale.ts`                                                                        | `localeSchema`, the rule every locale follows                          |
| `play-context.ts`                                                                  | `SystemModulePin`, `CampaignContext`, `SessionContext`, `TurnMetadata` |
| `aggregate-root.ts`, `versioned-aggregate-root.ts`, `entity.ts`, `value-object.ts` | the domain bases (7.3, 7.7)                                            |

Only types that at least two contexts' `domain/` folders need go here. A type that one context
owns and others merely mention stays with its owner and is imported with `import type`. The
shared kernel holds plain types and schemas, not classes that would cross every context's
boundary: characters' `PackRef` value object wraps `PackScopedRef` inside characters, while events,
rows and tool schemas carry the plain type.

### 1.6 The layer rule inside a library

| Layer                             | May import, inside its library                                         | May import from other projects                                                                                                                          |
| --------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain/`                         | `domain/`                                                              | `@storywarden/shared/domain` and `@storywarden/shared/util`; other projects' public APIs with `import type` only; the packages `zod` and `@nestjs/cqrs` |
| `application/`                    | `application/`, `domain/`                                              | whatever its project's tags allow                                                                                                                       |
| `infrastructure/`                 | `infrastructure/`, `application/` (the ports it implements), `domain/` | whatever its project's tags allow                                                                                                                       |
| `presenters/`                     | `presenters/`, `application/`, `domain/`                               | whatever its project's tags allow                                                                                                                       |
| `testing/`                        | anything in its library                                                | whatever its project's tags allow, plus other projects' `/testing` entry points                                                                         |
| `<context>.module.ts`, `index.ts` | every layer                                                            | whatever its project's tags allow                                                                                                                       |

Plus four rules that hold everywhere:

- Nothing outside `presenters/` imports it, except the library's module files and `index.ts`.
- No layer imports its library's `index.ts` or module files (`..`, `../index`,
  `../combat.module`), which re-export or wire every layer. That is what lets `PlayModule` wire
  play's own providers without an import cycle.
- Only spec files (`*.spec.ts`, `*.spec.tsx`) and `testing/` folders import a `testing/` folder or
  an `@storywarden/*/testing` entry point.
- Spec files are exempt from the layer table: a spec may import any layer of its own library.

Three decisions, with reasons:

- **A domain may import `@storywarden/shared/util`.** Its helpers (JSON pointer paths, error
  messages, JSON Schema compilation, `promiseTry`) do no I/O and import no other project, like
  `zod`. Several domain files use the JSON pointer helpers (`advancement.types.ts`,
  `character-state.types.ts`, `check.types.ts`, `summed-value-evaluator.ts`); moving them into the
  shared kernel would mix language helpers with the common domain language. Shared's `/process`
  reads the filesystem, so it is an entry point of its own, which a domain may not import.
- **A domain may import another context's types with `import type`.** Taking every type that one
  domain mentions from another context into the shared kernel would turn `shared` into a dumping
  ground. Types are erased at run time and add no coupling of behaviour. Value imports (schemas,
  functions, classes) of other contexts stay forbidden in `domain/`. Example: `combat.types.ts`
  imports `type EffectExpiryContext` from `@storywarden/characters`, and takes
  `runtimeSubjectRefSchema` from `@storywarden/shared/domain`.
- **Presenters may import `domain/`.** A tool's DTO schemas describe domain values
  (`RuntimeSubjectRef`, `Visibility`), and forbidding the import would only force pass-through
  re-exports in `application/`.

Enforcement: a small generator, `eslint/layers.mjs`, builds one flat-config block per layer with
`@typescript-eslint/no-restricted-imports` patterns: regular expressions on relative paths
(`^(?:\.\./)+(?:application|infrastructure|presenters)(?:/|$)` for `domain/`, and so on), on
`@storywarden/*` paths (`allowTypeImports: true` for the domain's cross-project rule) and on
packages (`DOMAIN_PACKAGES`). A relative path names a layer folder only when it climbs out of its
own layer, so the patterns hold as long as no folder inside a layer carries a layer's name. The
same blocks carry the testing rule, the entry-point rule of 1.2, and `SPEC_ONLY_FOLDERS`, which
lets only specs import play's `application/module-examples/` (2.2). The pattern against a
library's root files holds as long as no `index.ts` or module file inside a layer has a folder next
to it. A file gets one setting of the rule, from the last block that matches it, so each block
carries every pattern for its files. No lint plugin is needed. `tools/architecture/` pins it (9.5).

Two limits. An e2e project is test code throughout, so the testing rule leaves `apps/*-e2e/` out;
only the entry-point rule applies there. And `no-restricted-imports` sees only static `import` and
`export … from` statements: a dynamic `import()` passes it. No source file uses a dynamic import,
and review keeps it so.

---

## 2. Context map

### 2.1 What each library owns

The contexts, in the order of the dependency chain (1.4), then the libraries that are not
contexts, then the apps. Each context's commands, queries and aggregates are in 7.7.

- **`audit`**: the event log, turns, turn explanations and the owner audit. A turn starts, records
  the GM's response, completes and fails through its commands, and the turns a stopped process
  left in progress are abandoned through one too (7.6); its queries answer `/audit` and
  `/explain-turn`, which list the same owner audit, of a session and of one turn: the structured
  explanations, and the rolls and hidden events no explanation covers. Its event log and
  explanation ports are shared: other contexts write them inside their own transactions (2.2, 7.5).
- **`rules`**: rules packs, the compendium and rules search, and the rules tools. Every lookup reads
  one pack, the campaign's pinned module's, whose id the repository port requires.
- **`characters`**: runtime subjects. Characters (schema, creation, import and export, sheet
  reloads, reconciliation), a subject's resources and effects and their recovery, advancement and
  its derived state, a character's owned items and prepared powers, and encounter entities; the
  character, owned item, power, encounter entity, runtime state, effect and recovery tools.
- **`combat`**: combat, initiative, time, travel and rest, recorded as a session's progression;
  the combat tools. The one event-sourced context (7.4).
- **`checks`**: checks, saves, attacks and contests, their resolution contracts and evaluators, and
  the dice; the dice and check tools. It holds no state: a resolution reads profiles and sheets and
  writes one audit entry, and a free roll writes one too. Every roll draws its seed from the
  engine (`DiceSeeds`), never from a tool's input (7.5). A profile may declare parameters, which a
  request fills with `profileArguments` and the `{name}` placeholders of its term paths read;
  checks validates them when a module loads and when a request resolves, and holds no rule of any
  one game (`systems/README.md`, "Resolution Profiles").
- **`campaigns`**: campaigns and their pin, policy versions and policy files, sessions with their
  scene and recap, checkpoints, canon and campaign drafts; the scene tools.
- **`narrative`**: typed narrative refs, relationships, consequences, threads, their projection
  into the GM's context, and narrative influences; the narrative tools.
- **`game-systems`**: discovering, loading, containing and validating system modules, the
  capability contract, the registry of loaded modules, the adapters that serve each context's
  system port (5.3), the built-in advancement providers (2.4), and module authoring checks.
- **`play`**: the use cases. The facade the TUI drives (`StorywardenService`), the live session
  (its opening, its GM turns and its wrap-up as operations any GM drives, with the compositions
  of the internal GM around them, and campaign drafts), the GM and draft agents on the AI runtime
  port, the tool server (the order of the tools and the tools of an external GM), and the module
  example harness that only specs use. Its commands are the flows it
  orchestrates across the contexts; it stores no state of its own, and its `domain/` holds the
  rules of what a live session has in progress: its turn and the begun step of its opening or
  wrap-up (7.6).
- **`core`**: the technical base. `/config` (the environment, `ConfigModule`), `/database` (the
  connection, the Drizzle client, the transaction runner, the schema of every table, the query
  helpers and the migrations), `/ai` (the provider-neutral `AgentRuntime` port, its
  `StructuredOutputError` and `parseStructuredOutput`, the provider config, `AgentRuntimeModule`
  and `UnconfiguredAgentRuntime`, none of which imports a provider SDK), `/ai-providers` (the
  OpenAI API and Claude API adapters, which import the SDKs, and `AiModule`, which provides the
  configured one), `/filesystem` (contained paths), `/mcp` (the `@Tool` decorator, the tool registry and
  contract, the schemas every tool area shares) and `/testing`.
- **`shared`**: the shared kernel and the domain bases (`/domain`, 1.5), errors, JSON Schema and
  JSON pointer helpers (`/util`), what an app's entry reads of the Node process it runs as
  (`/process`: `runsAsProgram`), and spec helpers (`/testing`).
- **`plugin-srd5e-v1`**: the advancement-derived-state provider of the 5e SRD modules,
  system-specific code that a module cannot express as data.
- **`apps/tui`**: the ink terminal app, a thin client of play's facade on the application context
  of `TuiModule`.
- **`apps/mcp-server`**: the MCP stdio server an MCP client starts with no required arguments: it
  serves play's host tools, which create, choose and open campaigns and sessions, and the session
  tools of the session its client opened, which the client's model drives as an external GM (5.6).
- **`apps/module-check`**: `npm run module:check`, the module authoring checker on the application
  context of `ModuleCheckModule` (game-systems alone).
- **`apps/mcp-server-e2e`**: the specs that drive the built MCP server process (9.3).

### 2.2 Decisions in the context map

- **Encounter entities belong to `characters`.** An encounter entity is a runtime subject like a
  character: it has resources, effects and recovery, and checks read its sheet through
  `RuntimeSubjectSheets`. Combat only references it by `RuntimeSubjectRef`. Moving it to combat
  would add the edges `checks` → `combat` and `combat` → `rules` and split the runtime-subject
  model in two. The cost is two ports, which characters owns and combat implements (5.4):
  `CombatantRemoval`, because removing an entity removes its combatants, which are combat state,
  and `SessionEncounters`, because an entity may join only an encounter of its own session that has
  not ended. An entity belongs to the session that instantiated it, not to combat: it may serve as
  a check subject, a social NPC or a trap, and combat may start its encounter later or never.
- **Checkpoint saving is `campaigns`'.** A checkpoint needs the session, the checkpoints, the event
  log and the campaign's party, and no live-session state, so `SaveCheckpointCommand` is a
  campaigns command, which the scene tools and the session handle dispatch. A checkpoint is saved
  with its campaign and session and loaded only in its campaign (5.8).
- **The campaign studio is split by layer.** Writing a draft into canon is `campaigns`
  (`WriteCampaignDraftCommand`). The draft's brief and its submission
  (`GetCampaignDraftBriefQuery`, `SubmitCampaignDraftCommand`) and the draft agent, which calls the
  AI runtime, are `play` (`application/studio/`, run by `DraftCampaignHandler`), next to the GM
  agent. Agents live with the use case that runs them; 7.8 describes the brief and the submission.
- **The tool server is `play`.** It assembles the tools of one session from every context, so only
  `play` may own it: `TOOL_PROVIDERS`, `ToolRegistries` and `GmToolRegistries`
  (`application/tool-server/`). The internal GM takes its tools in process. Play's own tools for an
  MCP client, the host tools that list, create and open campaigns and sessions, live with the use
  cases they expose, in `presenters/mcp/` with `HostToolRegistries` (6.5). The process that serves
  them over stdio is the app `apps/mcp-server`, which parses its own arguments and holds its
  client's connection (5.6).
- **Module authoring is `game-systems`, the example harness is `play`.** The checker and example
  loading and validation are static checks of a module directory: `game-systems`
  (`application/authoring/`). Running an example executes mechanics on a real database through
  characters, combat, checks and campaigns, which is what `play` composes; only specs use it.
  Keeping it in `play` also keeps the authoring-only invariant structural: nothing in the runtime
  path imports `application/module-examples/`, and the game-systems loader has no examples section
  (`SPEC_ONLY_FOLDERS` in `eslint/layers.mjs` lets only specs import `module-examples/`).
- **Specs that load a real system module live where loading is allowed.** Only `game-systems` and
  `play` may import the loader. A context that `game-systems` depends on (`characters`, `combat`,
  `checks`, `narrative`, `rules`) may not, so its specs that load `example-fantasy` or
  `srd5e-basic`, and the content specs of the bundled `srd5e-basic` module, live in
  `libs/game-systems/src/bundled-systems/`. They are integration specs of characters against real
  modules; unit specs of characters stay next to their subjects. Specs in `play` load modules in
  place, next to their subjects.
- **The event log and the explanations are shared ports.** `audit` owns `EventLogRepository` and
  `ExplanationRepository`, and every other context writes them directly, inside the transaction of
  the change it records. A command dispatched to audit would run outside that transaction (7.5).

### 2.3 The tool areas

Registration order is the order of this table, and within a class the order of its methods
(section 6). 57 tools in all; `record_narrative_influence` is listed only where a turn is
available (6.4). Play's 31 host tools are not among them: they have a list of their own (6.5).

| Class                     | File                                                             | Tools |
| ------------------------- | ---------------------------------------------------------------- | ----- |
| `DiceTools`               | `libs/checks/src/presenters/mcp/dice.tools.ts`                   | 1     |
| `RulesTools`              | `libs/rules/src/presenters/mcp/rules.tools.ts`                   | 5     |
| `CharacterTools`          | `libs/characters/src/presenters/mcp/character.tools.ts`          | 3     |
| `SceneTools`              | `libs/campaigns/src/presenters/mcp/scene.tools.ts`               | 4     |
| `OwnedItemTools`          | `libs/characters/src/presenters/mcp/owned-item.tools.ts`         | 3     |
| `PowerTools`              | `libs/characters/src/presenters/mcp/power.tools.ts`              | 3     |
| `EncounterEntityTools`    | `libs/characters/src/presenters/mcp/encounter-entity.tools.ts`   | 2     |
| `RuntimeStateTools`       | `libs/characters/src/presenters/mcp/runtime-state.tools.ts`      | 4     |
| `EffectTools`             | `libs/characters/src/presenters/mcp/effect.tools.ts`             | 4     |
| `RecoveryTools`           | `libs/characters/src/presenters/mcp/recovery.tools.ts`           | 1     |
| `NarrativeStateTools`     | `libs/narrative/src/presenters/mcp/narrative-state.tools.ts`     | 7     |
| `NarrativeInfluenceTools` | `libs/narrative/src/presenters/mcp/narrative-influence.tools.ts` | 1     |
| `CombatTools`             | `libs/combat/src/presenters/mcp/combat.tools.ts`                 | 15    |
| `ChecksTools`             | `libs/checks/src/presenters/mcp/checks.tools.ts`                 | 4     |

The schemas every area shares are in `libs/core/src/mcp/common.dto.ts`; narrative's two classes
share `libs/narrative/src/presenters/mcp/dto/narrative.dto.ts`. A schema that another area of the
same library reuses stays exported from the area that owns it (`recovery.tools.ts` imports
`resourceMutationSchema` from `runtime-state.tools.ts`).

### 2.4 Plugins

Only `game-systems` imports a plugin, in one file:
`libs/game-systems/src/infrastructure/built-in-advancement-providers.ts`.

- `characters` owns the port `AdvancementProviders` (`application/ports/advancement-providers.port.ts`),
  an abstract class with `abstract readonly registry: AdvancementDerivedStateProviderRegistry`.
  `AdvancementDerivedStateService` injects it. The provider contract itself is a data shape that
  characters owns, which a plugin implements.
- `game-systems` provides `BuiltInAdvancementProviders`, which extends that port with the registry
  built from the plugins. `GameSystemRegistry` hands its registry to the loader and to module
  validation, and `GameSystemsModule` binds the port to it for its own handlers (module-check's
  `CheckModulesHandler`).
- `ContextPortsModule` binds the port for the other contexts (5.4), because `characters` may not
  import `game-systems`.
- A provider keeps no copy of a module's data. Its `createLookup(compendium)` builds the lookup it
  compiles with from the compendium records of the module that names it (characters'
  `AdvancementCompendium`, a shape a loaded module's records match), and game-systems'
  `RegistryCharacterRulesLookups` serves that lookup for a pin through characters'
  `CharacterRulesLookups` port (5.2). The `srd5e_v1` lookup reads classes, subclasses, species,
  backgrounds, features, items, spells and skills, and refuses a record a sheet names that the
  compendium lacks.
- A provider may also set a system's rules for a character's owned items and prepared powers: its
  optional `ownedCollectionRules(input)` reads the sheet, the module's config and the lookup, the
  input `compile` reads, and returns characters' domain `OwnedCollectionRules`. Each rule judges
  one change next to the rest of the collection and names why it refuses it, or answers `null`,
  and the rules state the character's preparation limits for the GM. `AdvancementDerivedStateService`
  reads them from the provider the module names, and `CharacterCollectionRules` serves them for a
  character's stored sheet or a reloaded one; a module whose provider sets none has none (7.7).
  The `srd5e_v1` rules are one suit of armor and one shield equipped at a time, and the Cleric's
  prepared spells: only its class's list, of a level it has spell slots for, and as many spells of
  level 1 or higher as its class table's `preparedSpells` (4, 5 and 6 at levels 1 to 3), not
  counting cantrips and the spells a feature always has prepared.
- A provider may also compute an encounter entity's derived cache: its optional
  `encounterEntityDerivedCache(input)` reads the entity's blueprint ref, its module state (the data
  of the compendium record it was instantiated from) and the lookup, and returns the cache at the
  paths a character's cache uses, so resolution profiles read an entity as they read a character.
  `AdvancementDerivedStateService` reads it from the provider the module names, and characters'
  `EncounterEntityDerivedCaches` serves it for an entity, which `RuntimeSubjectSheets` gives the
  checks, and the instantiation, which starts the entity's resources against it; a module whose
  provider computes none leaves every entity an empty cache. An entity's module state never
  changes after it is instantiated, so the cache is computed each time it is read and never
  stored: no column, and no stale cache when the provider changes. A provider that fails names the
  entity (`EncounterEntityDerivedCacheError`). An instantiation it fails writes nothing and is
  refused with `EncounterBlueprintNotInstantiableError`, which names the blueprint and the provider
  instead of the entity it rolled back, and tells the GM to pick another creature or to report the
  record to the campaign's owner. The `srd5e_v1` provider computes a creature's from its record
  (`creature-derived-cache.ts`): Armor Class and average hit points, each ability's modifier and
  save, each skill's bonus or else its ability's modifier, and the hit bonus of each attack action
  by its id; an entity of another blueprint kind gets an empty cache.

No other context imports a plugin, so system-specific code is registered at wiring time and the
contexts never import a provider. A plugin's spec builds its own registry with `withLookupCheck`
from `@storywarden/characters` instead of importing game-systems, and its lookup from a compendium
of its own; the specs in `libs/game-systems/src/bundled-systems/` compile on the real modules.

---

## 3. Names

### 3.1 File suffixes

A file holds one main thing, and its name says the role: `<name>.<role>.ts`, kebab-case. A class
in it repeats the role (`start-combat.handler.ts` holds `StartCombatHandler`). The list is closed:
a role that is not in it gets a plain file name equal to its main class or function in kebab-case
(`combatant-remover.ts` holds `CombatantRemover`, `combat-changes.ts` holds `CombatChanges`), as
Nest's `class` and `provider` schematics do.

| Suffix           | Layer                                                                         | Holds                                                                          | Example in this repo                                                                                     |
| ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `.module.ts`     | library root; next to an app's `main.ts`                                      | a Nest module                                                                  | `combat.module.ts` → `CombatModule`; `apps/tui/src/tui.module.ts` → `TuiModule`                          |
| `.service.ts`    | `application/`                                                                | a service that several handlers or another context share                       | `recovery-state.service.ts` → `RecoveryStateService`                                                     |
| `.repository.ts` | `application/ports/`                                                          | a repository port, an abstract class                                           | `ports/combat-state.repository.ts` → `CombatStateRepository`                                             |
| `.repository.ts` | `infrastructure/persistence/`                                                 | its adapter, prefixed by the technology                                        | `drizzle-combat-state.repository.ts` → `DrizzleCombatStateRepository`                                    |
| `.port.ts`       | `application/ports/`                                                          | any other port, an abstract class named for what it provides, without a suffix | `ports/combat-system-source.port.ts` → `CombatSystemSource`; `ai/agent-runtime.port.ts` → `AgentRuntime` |
| `.command.ts`    | `application/commands/`                                                       | a command                                                                      | `start-combat.command.ts` → `StartCombatCommand`                                                         |
| `.query.ts`      | `application/queries/`                                                        | a query                                                                        | `get-combat-state.query.ts` → `GetCombatStateQuery`                                                      |
| `.handler.ts`    | next to its command or query; event handlers in `application/event-handlers/` | a command, query or event handler                                              | `start-combat.handler.ts` → `StartCombatHandler`; event handlers: allowed, none exists (7.5)             |
| `.event.ts`      | `domain/events/`                                                              | a domain event, past tense                                                     | `combat-started.event.ts` → `CombatStartedEvent`                                                         |
| `.saga.ts`       | `application/sagas/`                                                          | a saga                                                                         | allowed, none exists (7.6)                                                                               |
| `.factory.ts`    | `domain/factories/`                                                           | a factory of an aggregate                                                      | allowed, none exists: aggregates have static factories (`Campaign.create`, `Session.start`)              |
| `.read-model.ts` | `domain/read-models/`                                                         | a query's answer                                                               | `combat-snapshot.read-model.ts` → `CombatSnapshotReadModel`                                              |
| `.mapper.ts`     | `infrastructure/persistence/`                                                 | converts between an aggregate or its events and rows                           | `combat-session.mapper.ts` (`encounterRow`, `combatantRow`, …), `progression-event.mapper.ts`            |
| (none)           | `domain/`                                                                     | an aggregate, an entity                                                        | `combat-session.ts` → `CombatSession`; `combatant.ts` → `Combatant`                                      |
| (none)           | `domain/value-objects/`                                                       | a value object                                                                 | `dice-expression.ts` → `DiceExpression`                                                                  |
| `.error.ts`      | `domain/`                                                                     | a domain error                                                                 | `active-encounter-not-found.error.ts` → `ActiveEncounterNotFoundError`                                   |
| `.types.ts`      | any                                                                           | types and zod schemas of one concept, no class                                 | `combat.types.ts`, `progression-record.types.ts`                                                         |
| `.loader.ts`     | `infrastructure/`                                                             | reads and parses files                                                         | `combat-definitions.loader.ts`, `system-module.loader.ts`                                                |
| `.tools.ts`      | `presenters/mcp/`                                                             | an MCP tool class: the GM's controller                                         | `combat.tools.ts` → `CombatTools`                                                                        |
| `.dto.ts`        | `presenters/mcp/dto/`; `libs/core/src/mcp/`                                   | tool input and output schemas                                                  | `dto/narrative.dto.ts`, `common.dto.ts`                                                                  |
| `.decorator.ts`  | `libs/core/src/mcp/`                                                          | a decorator                                                                    | `tool.decorator.ts`                                                                                      |
| `.spec.ts(x)`    | next to its subject                                                           | a spec                                                                         | `combat-changes.spec.ts`                                                                                 |

More rules:

- A subject with several specs gets `<subject>.<aspect>.spec.ts`:
  `system-module.loader.capabilities.spec.ts`, `combat-session.encounters.spec.ts`.
- The collaborators of a split class live in a folder named after the main file, with the role's
  dot as a hyphen: `drizzle-turn.repository.ts` and `drizzle-turn-repository/`,
  `drizzle-combat-session.repository.ts` and `drizzle-combat-session-repository/`. ESLint caps a
  production file at 400 lines and a function at 150, so a class that outgrows them splits by
  responsibility into collaborators, and its path and exports stay.
- Apps keep their own file names: React components and hooks do not take Nest suffixes.

### 3.2 Old names in code and in data

Code identifiers use the context names: `Combat` (not `Cadence`), `Character` or `Characters` (not
`Actors`), `Check` or `Checks` (not `Resolution`). "Resolution" stays as a plain English noun where
it means resolving a check (`CheckResolutionRequest`, `AttackResolutionResult`,
`check-resolution.ts`).

These keep the older names, because changing them breaks stored data, the module format or the
GM's contract:

- **Persisted values:** table and column names (`session_cadence_state`, and its Drizzle table
  `sessionCadenceState`), event log kinds (`resolution_resolved`, `cadence_progressed`) and
  progression record kinds.
- **The system module format:** manifest keys and YAML sections (`cadence`, `resolution`,
  `advancement_derived_actor_state`) in `systems/`, and the identifiers that name them where
  game-systems loads and checks them and play's example harness runs them
  (`loadCadenceSection`, `CadenceIntegrityInput`, `ResolutionIntegrityInput`,
  `AdvancementDerivedActorStateConfig`, `runCadenceExample`, `runResolutionExample`, the
  diagnostic codes `module_cadence_invalid` and `module_resolution_invalid`).
- **What the GM sees:** MCP tool names, descriptions and JSON property names (`get_cadence_state`,
  the `cadence` snapshot in combat tool results, `sourceOfResolution`, `actorSubject`), pinned by
  the `tools/list` snapshot; the `cadence` key of the GM's context packet; and the error text the
  tools return for a subject they cannot resolve
  (`Resolution subject not found: invalid subject reference`), which the GM and the specs read.
- **Ordinary English:** `CharacterScope` and `ScopeCoordinates`, where "scope" means the campaign a
  character belongs to, not a dependency injection scope; `actor`, the subject that acts in a check
  (`actorSubject`); and the campaign policy key `rewardCadence`.

Any other identifier that carries one of the old context names is a leftover to rename.

---

## 4. NestJS modules

### 4.1 One module per library

Each context library exposes one module, `<Context>Module` in `src/<context>.module.ts`. It lists
every provider of the library (ports bound to adapters, the services that remain, the command,
query and event handlers, the tool classes) and exports only what other libraries inject.

```ts
// libs/rules/src/rules.module.ts
@Module({
  // A rules lookup is logged to the event log.
  imports: [AuditModule],
  providers: [
    { provide: RulesRepository, useClass: DrizzleRulesRepository },
    IndexRulesPackHandler,
    LookUpRulesHandler,
    GetCompendiumEntryHandler,
    GetCompendiumRecordsHandler,
    GetRelatedRecordsHandler,
    GetPlayBundleHandler,
    SearchRulesHandler,
    RulesTools
  ],
  exports: [RulesRepository, RulesTools]
})
export class RulesModule {}
```

- The module binds ports directly with `{ provide: Port, useClass: Adapter }`. No
  `withInfrastructure` dynamic module: there is one persistence per port, and specs override a
  provider with `Test.createTestingModule(...).overrideProvider(...)` or bind the port in a testing
  module of their own.
- Handlers are providers and are never exported: `CqrsModule` finds every `@CommandHandler`,
  `@QueryHandler` and `@EventsHandler` of the application context when it bootstraps (7.7).
- Tool classes are providers of their context's module and are exported for `play`, which builds
  the registry from them in the order of `TOOL_PROVIDERS` (section 6).
- Another context module is imported only for a provider that this module's providers inject.
  Core needs no import: `ConfigModule` and `DatabaseModule` are global.
- `index.ts` exports the module, the ports, the commands, queries and events other projects
  dispatch or handle, the services other projects inject, the tool classes, and the types and
  functions of their signatures. It exports injectable classes as values (`export { CombatTools }`),
  never with `export type`, because a class that Nest injects must exist at run time (4.3).
  `testing/index.ts` exports the `Drizzle*` adapters and whatever else only specs elsewhere need.

Global modules: `ConfigModule` and `DatabaseModule` (core), `CqrsModule.forRoot()` (global by
design, imported once per application context, 7.7) and `ContextPortsModule` (5.4). Nothing else
is global.

The database: the connection is node:sqlite's `DatabaseSync` (`GameDb`), and nothing injects the
driver's class. `DatabaseModule` exports the connection as the abstract class `GameDatabase`
(`libs/core/src/database/game-database.ts`), the Drizzle client on it as the abstract class
`DrizzleDatabase` (`db: DrizzleDb`), and the `TransactionRunner` (section 8). A repository
injects `DrizzleDatabase`; only core's own migration runner and transaction runner touch the raw
connection. Nothing uses a string or symbol token for the database, and there is no
`@nestjs/drizzle`: it injects with a string token and would own a connection of its own.

Root modules:

- **`PlayModule`** (`libs/play/src/play.module.ts`) is the root of the runtime: the core modules,
  `CqrsModule.forRoot()`, every context module, `GameSystemsModule.forRoot({ systemsRoot })`,
  `ContextPortsModule` and play's own providers. `PlayModule.forRoot` takes the environment, an
  optional database file, the user's machine for the default data directory (`machine`), the
  path the app resolves (`systemsRoot`), the module that provides the agent runtime (`ai`, see
  "The AI provider" below), and a replacement only specs pass: `characterRulesLookups`. It
  exports what the MCP server's root module injects: `HostToolRegistries`.
- **Each app** has one root module next to its `main.ts`: `TuiModule.forRoot(env, paths, machine)`
  imports `PlayModule.forRoot` with `AiModule`; `McpServerModule.forRoot(paths)` imports
  `PlayModule.forRoot` on the database file and system modules of its paths, with
  `UnconfiguredAgentRuntime` (5.6); `ModuleCheckModule.forRoot({ systemsRoot })` imports
  `GameSystemsModule.forRoot` and, because it does not import `PlayModule`, `CqrsModule.forRoot()`
  for the queries it dispatches.
- **`GameSystemsModule` imports no context module**, only what core provides globally, so
  module-check boots without `play`, the contexts or a database.

Bootstrap and shutdown:

- **No fallible work at bootstrap after the database opens.** Nest closes nothing when a provider
  fails at bootstrap, and the rejected promise gives no context to close; modules build their
  providers concurrently. The connection is the one resource a context holds, so `PlayModule`
  makes the database options factory inject `AppConfig` and `AgentRuntime`: the configuration and
  the runtime are built, or fail, before the database opens, and `SqliteGameDatabase.open` closes
  the connection again when a migration throws. A provider built after the database does no work
  that can fail on data, files or the network in its constructor or factory; such work runs on
  first use (`GameSystemRegistry.get(pin)`, a host tool that opens a session).
- **Constructors do no I/O.** A constructor may validate and build lookup maps (pure computation).
  A class that needs I/O before it can be built gets a factory that does the I/O and then calls
  `new`, as `SqliteGameDatabase.open` opens and migrates the database for `DatabaseModule`'s
  factory.
- **Context options.** Every entry point creates its context with
  `NestFactory.createApplicationContext` and an instance of `NestApplicationContextOptions` (4.2):
  `abortOnError: false`, so a failed bootstrap rejects instead of ending the process, and
  `logger: false` in the TUI and the specs, which own stdout, or `StderrLogger` in the MCP server
  (5.6).
- **Closing.** `DatabaseModule` closes the connection in `onModuleDestroy`; closing a context twice
  is safe. The TUI and the MCP server call `enableShutdownHooks(['SIGTERM', 'SIGHUP', 'SIGINT'])`,
  so a signal closes the context before the process ends; module-check holds no resource and
  registers none. In the TUI, ink reads the terminal in raw mode, so Ctrl+C stays a key press that
  the app handles, and the TUI closes its context on exit and on the forced exit too.
- **Configuration.** `ConfigModule.forRoot(env)` provides `AppConfig`, a class built by
  `loadConfig(env)` from the environment it is given. Only the TUI's entry passes `process.env`,
  into which it first loads the `.env` file of the folder it starts in, if there is one
  (`loadOptionalEnvFile` in `apps/tui/src/env-file.ts`). The file is optional, so an installed TUI
  starts in any folder; a variable already set wins over the file, and a file that exists but
  cannot be read fails the start with an error that names it. The MCP server process passes an
  empty environment (its data file comes from its arguments or its entry, and it runs no agent),
  and specs pass their own.
- **The AI provider.** The app chooses the module that provides the `AgentRuntime` and passes it
  to `PlayModule.forRoot` as `ai`, because the provider adapters bring their SDKs into a bundle,
  over 2 MB, and only a process that runs a GM needs them. Core keeps them out of `/ai` in an
  entry point of their own, `/ai-providers`. `TuiModule` passes `AiModule`, the adapter of the
  provider `STORYWARDEN_PROVIDER` names, because every session the TUI opens runs the internal GM.
  The variable has no default: `loadAiConfig` reads no AI config when it is unset or blank, and
  `AiModule` then fails the bootstrap, before the database opens, with a message that names the
  variable, its values (`anthropic_api`, `openai_api`) and the key each needs. The MCP server
  process runs no GM and passes `AgentRuntimeModule.forRuntime(new UnconfiguredAgentRuntime(...))`
  with a reason of its own, `MCP_SERVER_RUNS_NO_GM`: sessions open, and every run and generation
  rejects with it instead of asking for a variable the server cannot use. `/ai-providers` imports
  `/ai` (the port, the helpers, each provider's config reader) and never the other way round, so
  `apps/mcp-server-e2e/src/bundle-contents.spec.ts` can fail when any module of
  `libs/core/src/ai-providers/`, or a provider SDK, reaches the server's bundle. Play's spec
  helpers pass a scripted runtime or a module (`ai`), one or the other, and
  `UnconfiguredAgentRuntime` with its default reason, `AI_PROVIDER_NOT_SET`, when the spec passes
  neither (`createPlayApplication`).
- **Data directory.** One data directory per user holds the database and the campaign files, so
  the TUI and the MCP server open the same database by default. `resolveDataDir(env, machine)` in
  core's `/config` finds it: the folder `STORYWARDEN_DATA_DIR` names, or else `Storywarden` in the
  platform's data folder (`~/Library/Application Support` on macOS, `%APPDATA%` on Windows,
  `$XDG_DATA_HOME` or `~/.local/share` elsewhere). It is not part of `AppConfig`, because it also
  depends on the machine (`UserMachine`: `platform` and `homeDir`), which only an app's entry reads
  from the process; specs pass their own values. `PlayModule` opens
  `resolveDatabaseFile(env, machine)` unless it is given a `dataFile`; without the variable and a
  machine there is no default, and the bootstrap fails. A `.storywarden-data` folder in the working
  directory is not picked up; development names it in `.env`.

### 4.2 Ports are abstract classes

A port is an `abstract class`, so it is both the TypeScript contract and the injection token, and
consumers inject it by type without `@Inject` strings. Nest cannot inject a TypeScript interface:
interfaces are erased, and the emitted parameter type is `Object`, which carries no identity.

```ts
// libs/audit/src/application/ports/event-log.repository.ts
/** The append-only log of everything that happened in a session, with each entry's visibility. */
export abstract class EventLogRepository {
  /**
   * Appends one event and returns its id. Its turn must be a turn of the same session, under the
   * policy version the turn started with, still in progress, in a session that is still open (7.6).
   */
  abstract append(
    sessionId: string,
    kind: string,
    payload: unknown,
    options: AppendEventOptions // { visibility; turn: TurnMetadata | undefined; settlesFailedTurn? }
  ): number;
  abstract checkTurn(sessionId: string, turn: TurnMetadata): void;
  abstract listRecent(sessionId: string, limit?: number): AuditEventEntry[];
  abstract listOwnerAudit(sessionId: string): AuditEventEntry[];
  abstract listOwnerAuditOfTurn(sessionId: string, turnId: string): AuditEventEntry[];
  abstract hasEvent(sessionId: string, kind: string): boolean;
}

// libs/audit/src/infrastructure/persistence/drizzle-event-log.repository.ts
@Injectable()
export class DrizzleEventLogRepository extends EventLogRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }
  /* override append(...), override listRecent(...), ... */
}
```

Adapters `extends` the port. `strictTypeChecked` includes
`@typescript-eslint/no-unsafe-class-instance-assignment`, which reports any value used where an
instance of a class is expected unless that class or a subclass created it: an object literal, and
an instance of a class that only `implements` the port. Nest's own wiring (`useClass`, `useValue`,
`useExisting`) never trips it, but specs and factories hand instances over by hand, so the rule
holds for every port. The rules:

- **A port has abstract members only:** no constructor, no fields, no concrete methods. Methods use
  method syntax, so `unbound-method` also checks calls made through the port. The types of its
  parameters and results sit in the port file (method inputs) or in `domain/` (records, and the
  schema a record type is inferred from), never in `infrastructure/`.
- **An adapter extends exactly one port**, calls `super()` first in its constructor, and marks each
  member it implements `override`.
- **A class that serves several ports extends none of them.** `GameSystemRegistry` (5.3) answers
  every system port. Each port gets a thin adapter that extends it and delegates to the class, and
  the binding uses `useClass` with that adapter, never `useExisting` with the class (5.4). A class
  that extends the one port it serves is bound with `useExisting`, so the alias hands out the same
  instance (`SystemModuleCatalog` → `GameSystemRegistry`).
- **A value Nest provides under a class token is an instance of that class**, built with `new`
  (`AppConfig`, `DatabaseOptions`, `GameSystemsOptions`), not a
  plain object of its shape. The rule treats a value of a mapped type (zod's inferred output, a
  `Pick<SomeClass, …>`) as an instance, so such a value gets through without being one; do not
  rely on that, build the instance.
- **An optional dependency** is an optional parameter with `@Optional()`, for a provider that some
  application contexts do not provide; no provider has one today. Add an explicit `@Inject(Port)`
  where the parameter's declared type is not the class alone: the decorator metadata cannot name a
  union with `undefined`.

An `@Injectable()` class takes its dependencies one by one, as `private readonly` parameter
properties typed as their classes or ports, however many there are, because Nest injects each
parameter by its type. A plain class with more than three dependencies, or two of one type, takes
one named deps object instead. Function-typed parameters are only for values read at each call
(`readTurn` in `sessionContextOf`).

`app.get()` and `moduleRef.get()` return `any` for an abstract token, so pass the type:
`app.get<EventLogRepository>(EventLogRepository)`.

Not every contract in `application/ports/` is a token. A data shape that a context owns and
another project implements or fills, and that no provider is injected as (the advancement
provider contract that a plugin implements, a system source's return type such as
`CombatSystem`), stays an interface.

### 4.3 The `import type` trap

With `emitDecoratorMetadata`, Nest reads a constructor's parameter types from metadata the compiler
emits. If the class of a parameter is imported with `import type`, the import is erased and the
metadata says `Object` (Oxc, which builds the apps and the specs; `tsc` would say `Function`).
Nest then fails at bootstrap, for example with
`Nest can't resolve dependencies of the BadGreeter (?, Object, NOW). Please make sure that the argument at index [0] is available in the current module.`
The same happens when a barrel exports the class with `export type`.

Rules:

- Import a class that a constructor injects with a value import.
- Export injectable classes from `index.ts` as values.
- Never turn on an auto-fix that converts value imports to `import type` for decorated files.

Guards:

- **Lint:** a local ESLint rule, `local/no-type-import-injection` in `eslint/` (about 40 lines, no
  type information needed), reports a constructor parameter of a decorated class whose type was
  imported with `import type`, unless the parameter carries its own `@Inject(token)`. No
  typescript-eslint rule catches this: `strictTypeChecked` does not include
  `consistent-type-imports`, and that rule skips decorated files.
- **Bootstrap:** aliases and unions of a class also lose it in the metadata, and lint cannot see
  them. So every library has a module spec, `<context>.module.spec.ts`, that compiles its module
  with `Test.createTestingModule` and resolves every exported provider (9.2), and every app has one
  spec that creates its root module's application context.

---

## 5. Run-time context

### 5.1 Singletons instead of scopes

Most wiring depends on run-time data: the system module a campaign is pinned to, the session, and
the turn in progress. Decision: **singleton providers everywhere, with the campaign and the session
passed as values.** No request-scoped providers (they bubble up to every consumer and skip
lifecycle hooks), and no child application context per campaign or session. A process has one
application context and one database connection; concurrent sessions in one process never share
state, because no provider holds a session.

### 5.2 The context values

```ts
// libs/shared/src/domain/play-context.ts
/** The exact system module a campaign is pinned to. */
export interface SystemModulePin {
  readonly systemModuleId: string;
  readonly systemModuleVersion: string;
}

/** A campaign and its pin: enough to read the campaign's state and its system definitions. */
export interface CampaignContext {
  readonly campaignId: string;
  readonly system: SystemModulePin;
}

/** The turn an event belongs to. */
export interface TurnMetadata {
  readonly turnId: string;
  readonly policyVersionId: number;
}

/** A session of a campaign, and the turn in progress when there is one. */
export interface SessionContext extends CampaignContext {
  readonly sessionId: string;
  readonly turn?: TurnMetadata;
}
```

- A command or query carries the `CampaignContext` or `SessionContext` it works on as its first
  field (`new StartCombatCommand(session, request)`), and a service method that reads the campaign
  or session takes it as its first parameter (`recoveryStateService.applyRecovery(campaign, input)`).
  No provider's constructor takes a campaign, a session or a system module.
- The pin travels with the campaign id, so a context resolves its definitions without reading the
  campaigns table (characters may not depend on campaigns).
- The turn is `session.turn`, read at the call, so an event carries the turn current at the moment
  of the append (5.5). `EventLogRepository.append` requires it: its options hold the visibility and
  the turn, both required, so a handler passes `session.turn` and an event that by its nature
  belongs to no turn writes `turn: undefined` (7.5).
- Repositories take plain ids.
- `campaignContextOf(campaign)` and `sessionContextOf(campaign, sessionId, readTurn)` in
  `libs/play/src/application/play-contexts.ts` build the values; only play builds them.

What a context value holds:

- **A context value carries only identity:** the campaign id, the pin, the session id and the
  turn, as the shared kernel's `CampaignContext` and `SessionContext`. No library extends them.
- **Data derived from the pin comes through a port** that `ContextPortsModule` binds (5.4), as the
  system definitions do (5.3) and the character rules lookups do (`CharacterRulesLookups`, whose
  `advancementDerivedStateLookup(pin)` serves the lookup the pinned module's advancement provider
  builds from that module's compendium).
- **Data that one call uses is an input of that call**, as the draft agent's suggestion is for
  `StartCharacterDraftCommand`, or the active policy version is a field of audit's
  `GetTurnExplanationQuery`.
- **Tests override such data through the port binding**, never through the context: the
  `characterRulesLookups` option of `PlayModule.forRoot` and of `McpServerModule.forRoot`
  replaces the registry's lookups, and specs pass `StaticCharacterRulesLookups` from characters'
  `testing/`.
- **A live session's commands carry the exact session value `OpenLiveSessionCommand` returned.**
  It keys the session's internal GM, which a session an external GM drives does not have, and its
  turn in progress in memory (`LiveSessionRuntimes`, a `WeakMap`), and its `turn` reads that
  runtime (7.6). Two handles of one session keep their own GM and turn, and a runtime goes with the
  last handle that holds its value. A copy of the value (`{ ...session }`) is no live session and
  fails with `No live session is open for session <id>`.

### 5.3 `GameSystemRegistry` and the system ports

`GameSystemsModule.forRoot({ systemsRoot })` provides `GameSystemRegistry`
(`libs/game-systems/src/infrastructure/game-system-registry.ts`). Its `get(pin)` returns the
validated `LoadedSystemModule` of a pin, loading it once per process and caching it by
`systemModuleId@systemModuleVersion` (the value object `ModuleRef`); it caches no failure.
`installed()` discovers the pins under the systems root, and `list()` loads every installed module
through the same cache. Loading stays contained under the systems root and uses
`BuiltInAdvancementProviders` (2.4). `get` refuses a folder that escapes the systems root, and one
whose manifest names another id or version (`SystemModulePinMismatchError`); `list()` leaves those
folders out, so one of them cannot break the system list. The registry is the runtime's only way to
load a module: the loader functions are test support (`@storywarden/game-systems/testing`), and
module authoring reads module folders through the `ModuleInspector` port.

Each `GameSystemsModule.forRoot(...)` is a dynamic module with one systems root. `PlayModule`
builds it once, imports it, and hands the same object to `ContextPortsModule.forRoot(gameSystems)`;
Nest identifies a dynamic module by reference, so both imports share one registry.

Contexts may not import `game-systems` (it imports them). So each context that reads definitions
owns a port: a lookup by pin that returns the part of a loaded module the context reads, a shape
the context owns and a loaded module matches.

| Context      | Port (`application/ports/`) | Returns for a pin  |
| ------------ | --------------------------- | ------------------ |
| `characters` | `CharactersSystemSource`    | `CharactersSystem` |
| `combat`     | `CombatSystemSource`        | `CombatSystem`     |
| `checks`     | `ChecksSystemSource`        | `ChecksSystem`     |
| `narrative`  | `NarrativeSystemSource`     | `NarrativeSystem`  |
| `rules`      | `RulesSystemSource`         | `RulesSystem`      |

```ts
// libs/combat/src/application/ports/combat-system-source.port.ts
export interface CombatSystem {
  cadence?: { definitions: CombatDefinitionsDocument };
}

export abstract class CombatSystemSource {
  abstract get(pin: SystemModulePin): CombatSystem;
}
```

A handler or service calls `this.systems.get(campaign.system)` where it needs the definitions,
at each call. What a context compiles from them is kept per pin, as the registry keeps modules:
narrative's `NarrativeKindCatalogs` compiles a pin's kind catalog on first use, and characters'
`FileSystemCharacterSchemas` and `FileSystemCharacterCreationConfigs` read a pin's schema and
creation config once.

`LoadedSystemModule` has every shape, so `GameSystemRegistry` can answer every port, but it
extends none of them (4.2). Each port gets a thin adapter in
`libs/game-systems/src/infrastructure/system-sources/` that extends the port and delegates to the
registry:

```ts
// libs/game-systems/src/infrastructure/system-sources/registry-combat-system-source.ts
/** The combat context's system source, served by the registry of loaded modules. */
@Injectable()
export class RegistryCombatSystemSource extends CombatSystemSource {
  constructor(private readonly registry: GameSystemRegistry) {
    super();
  }

  override get(pin: SystemModulePin): CombatSystem {
    return this.registry.get(pin);
  }
}
```

game-systems' own handlers (the system listing, `GetSystemModuleQuery` and module-check's
`CheckModulesQuery`) live in `application/`, so they read the registry through the port
`SystemModuleCatalog`, which `GameSystemRegistry` extends. `GetSystemModuleQuery` refuses a pin no
installed folder matches (`SystemModuleNotInstalledError`). The bindings of the other contexts'
ports live in `ContextPortsModule` (5.4).

### 5.4 Ports implemented by a context that depends on the consumer

Some ports point "up" the dependency graph: the system ports above, `AdvancementProviders` (2.4)
and `CharacterRulesLookups` are implemented by `game-systems`, and `CombatantRemoval` and
`SessionEncounters` (owned by `characters`) by combat's `CombatantRemover` and
`CombatSessionEncounters`. A Nest module cannot import a module that imports it without
`forwardRef`, and the TypeScript import would be a cycle anyway.

Decision: **`ContextPortsModule`**, a `@Global()` module in `libs/play/src/context-ports.module.ts`
that holds only bindings. `play` already depends on every context, and each context module stays
free of knowing who implements its ports. A port must be bound as soon as a provider that Nest
constructs injects it, or the application context fails at bootstrap.

```ts
@Global()
@Module({})
export class ContextPortsModule {
  static forRoot(gameSystems: DynamicModule, rulesLookups?: CharacterRulesLookups): DynamicModule {
    return {
      module: ContextPortsModule,
      imports: [gameSystems, CombatModule],
      providers: [
        // A class that serves one port extends it, so the alias hands out the same instance.
        { provide: AdvancementProviders, useExisting: BuiltInAdvancementProviders },
        { provide: CombatantRemoval, useExisting: CombatantRemover },
        { provide: SessionEncounters, useExisting: CombatSessionEncounters },
        // The registry serves every system port, so each port gets its own delegating adapter.
        { provide: CharactersSystemSource, useClass: RegistryCharactersSystemSource },
        { provide: CombatSystemSource, useClass: RegistryCombatSystemSource },
        { provide: ChecksSystemSource, useClass: RegistryChecksSystemSource },
        { provide: NarrativeSystemSource, useClass: RegistryNarrativeSystemSource },
        { provide: RulesSystemSource, useClass: RegistryRulesSystemSource },
        rulesLookups
          ? { provide: CharacterRulesLookups, useValue: rulesLookups }
          : { provide: CharacterRulesLookups, useClass: RegistryCharacterRulesLookups }
      ],
      exports: [
        AdvancementProviders,
        CombatantRemoval,
        SessionEncounters,
        CharactersSystemSource,
        CombatSystemSource,
        ChecksSystemSource,
        NarrativeSystemSource,
        RulesSystemSource,
        CharacterRulesLookups
      ]
    };
  }
}
```

`CombatModule` is a static module, one instance however often it is imported, so the aliases hand
characters the remover and the session encounters that `PlayModule`'s `CombatModule` provides;
`play.module.spec.ts` checks that, and that the advancement port resolves to the one
`BuiltInAdvancementProviders`.
`GameSystemsModule` binds `AdvancementProviders` a second time for its own handlers, because a
module cannot export a provider of a module it imports and module-check runs without
`ContextPortsModule`.

A context's own module spec provides the ports its module needs with a small global module from
its own `testing/` folder: `CharactersPortsModule.forSpec(...)` (which also binds the rules system
source of the `RulesModule` that `CharactersModule` imports, because a library that imports
characters may not import rules' `testing/`), `RulesPortsModule.forSpec(...)`,
`CombatPortsModule.forSpec(...)`, `ChecksPortsModule.forSpec(...)` and
`NarrativePortsModule.forSpec(...)`.

Two rules decide where a contract between two contexts lives:

- **The provider exports its class or port (the default).** If the consumer may import the
  provider (the edge is in 1.4, or the consumer is play), it injects the provider's exported port,
  service or query. If the edge is missing and adding it keeps the graph acyclic, the edge is
  added. One contract has one name.
- **The consumer owns a port, only against a cycle.** If the provider already depends on the
  consumer, directly or through other contexts, the consumer defines the port in its
  `application/ports/`, named for its need, with only what it reads, and `ContextPortsModule` binds
  it. System-specific code (the advancement providers in `libs/plugins/`) only ever implements
  ports.

A rule that spans two contexts belongs to the context whose state it changes, as a named class
with its own tests. Removing an encounter entity also removes its combatants, which are combat
state, so combat owns `CombatantRemover`; characters, which removes the entity and may not import
combat, owns the port `CombatantRemoval`. Likewise characters asks combat, through its port
`SessionEncounters`, which session started an encounter and whether it ended, before it brings an
entity into it (5.8). A step that only calls two contexts in sequence and owns no
state belongs to the play command that runs it. A rule never sits in play's wiring.

A repository writes only its own context's tables. It may read other contexts' tables in SQL, for
joins and reference checks, without an edge: audit's turn repository reads `sessions` and
`campaigns`.

### 5.5 Per-turn and per-call context

Decision: **explicit values everywhere, no async-local context.**

- **Handlers and services** take the `CampaignContext` or `SessionContext` of 5.2, in the command
  or query or as a parameter.
- **Tools** take the session of the call as the second parameter of every tool method (6.1). The
  repo's own `@Tool` decorator and registry (section 6) make that possible, and it keeps one rule
  for the whole code base: context travels as a value.

  Each path supplies the session when it invokes a tool:
  - the tools of a live session's GM (`GmToolRegistries`) run each call on the live session's
    value, whose `turn` reads the turn in progress, as one turn change, in the turn in progress
    or, for a tool that writes, in an implicit turn opened for it (7.6). The internal GM takes them
    in process, as the `AgentToolAccess.tools` of its agent session (and the scripted runtime in
    specs); the MCP server serves them for the session its client opened (5.6).

  Play's own tools for an MCP client take the client's connection instead of a session
  (`HostConnection`, 6.5): they choose which campaign and session the connection plays, so no
  session exists before they run.

- **The turn is lazy.** `sessionContextOf` builds `turn` as a getter over `readTurn`, read at each
  access, not when the session value is built. A live session's `readTurn` reads its turn in
  progress from memory (`LiveSessionRuntimes.turnOf`); no turn travels through a file. A tool or
  handler reads `session.turn` only where it uses it: at the append, after its checks passed, so
  an event carries the turn in progress when it is written, and a refused request never reads it. A
  handler reads the turn once per write and hands that read to whatever writes with it, so every
  row of the write names the same turn: combat's `CombatChanges` checks it with `requireTurn`, and
  characters' `RemoveEncounterEntityHandler` passes it to the `CombatantRemoval` port, whose
  `CombatantRemover` never reads `session.turn`.
- **`turnContextAvailable`** (gates `record_narrative_influence`) is an option of the registry,
  given when the registry is built for a process or a session (6.4).

`nestjs-cls` is not used: section 8 rules out `@nestjs-cls/transactional`, so nothing else needs
it.

### 5.6 The MCP server process

An MCP client, Claude Desktop first, starts `node apps/mcp-server/dist/main.js` with no required
argument and keeps it for as long as the client runs. The process serves every campaign of the
player's data directory: its client's model lists, creates and chooses campaigns, adds characters
and opens a session with play's host tools (6.5), then drives that session as an external GM with
the session tools (7.6). The open session belongs to the connection, which the app holds, never a
provider (5.1); stdio carries one client, so the process serves one connection.

- **`main.ts`** checks that the Node it runs on is 24.15 or newer and has `node:sqlite`
  (`node-runtime-check.ts`, section 10), then imports `launch.ts`, which parses the arguments with
  `parseMcpServerArgs` (`parse-mcp-server-args.ts`, next to its only user) and calls
  `startMcpServer` (`server.ts`). Every argument is optional: `--data-file` and `--systems-root`
  override the paths the server resolves, and only for a path they leave out does it resolve
  `resolveDatabaseFile(process.env, machine)` or the modules of its install (`bundledSystemsRoot`
  of the entry's `import.meta.url`, section 10), as every app finds them. Neither depends on the
  working directory, which is `/` when Claude Desktop starts the server; the Claude Desktop
  extension passes `--systems-root` because its layout is not the repository's
  (`docs/claude-desktop-extension.md`). `--stdio` is accepted and ignored. The process never starts
  Node itself: Claude Desktop's host refuses it.
- **Shutdown.** Once the server serves, `launch.ts` closes the database connection in a synchronous
  `process.on('exit')` listener, calls `enableShutdownHooks(['SIGTERM', 'SIGHUP', 'SIGINT'])` and
  closes the context when the client closes stdin. Claude Desktop stops a server with `SIGTERM` and
  ends the process at once, before Nest's asynchronous hooks run; the `exit` listener still closes
  the connection, which checkpoints the write-ahead log. Elsewhere Nest shares one shutdown between
  a signal and an explicit `close()`, then raises the signal again, and the listener finds the
  connection closed.
- **`createMcpServer`** creates the application context of `McpServerModule.forRoot(paths)` with
  `StderrLogger`: Nest's console logger with every level on stderr, at `fatal`, `error` and `warn`
  and without colours, because stdout carries the protocol. `startMcpServer` calls `serve()`, and
  closes the context before rethrowing when the server cannot serve.
- **`McpServerModule.forRoot(paths)`** imports `PlayModule.forRoot` on the paths' data file and
  systems root, with an empty environment and `UnconfiguredAgentRuntime` as its agent runtime
  (4.1): the client's model is the GM, so the bundle carries no provider SDK. It provides
  `StdioServer`.
- **`StdioServer`**, a thin wrapper over the MCP SDK (6.3), takes the tools of one new connection
  from `HostToolRegistries.connect()` and holds them for as long as it serves: play's host tools,
  then every session tool, all listed from the start, because Claude Desktop ignores
  `tools/list_changed`. It registers each in order with its zod schemas, connects
  `StdioServerTransport`, and closes the SDK server in `onModuleDestroy`. The root module's destroy
  hooks run first, so no call reaches a closed database. It sends play's `HOST_SERVER_INSTRUCTIONS`
  as the server's `instructions`, a copy of the GM protocol that `open_session` returns (6.5), and
  marks the text of a result the tool hides from the players for the model only (6.3).

`apps/mcp-server/src/testing/` has `connectHostTools` (a context from `createMcpServer` and the
tools of one connection, without stdio) and `openSessionTools` (the same after the connection chose
a campaign and opened its session) for the app's specs; `apps/mcp-server-e2e` drives the built
process (9.3).

### 5.7 Adding a context library

The checklist for a new context library; a new app follows the steps that apply to it.

1. **Project.** Create `libs/<context>/` with a `package.json` (its name `@storywarden/<context>`,
   its `exports` for `.` and `./testing`, and its tags `scope:<context>` and `type:feature` in
   `nx`), a `tsconfig.json` that references its `tsconfig.lib.json` and `tsconfig.spec.json`, and a
   `vitest.config.mts` that calls `defineProjectTests` from `tools/build/vitest-project.ts`, like its
   siblings. Run `npm install` so the workspace link exists, and `npx nx sync` for the project
   references.
2. **Boundaries.** Give `scope:<context>` a constraint in `eslint.config.mjs` (1.4), and add the
   tag to the constraints of the projects that may import it, keeping the graph acyclic.
   `tools/architecture/src/module-boundaries.spec.ts` fails until every tag meets a constraint.
3. **Layers.** `src/domain/`, `src/application/` (with `commands/`, `queries/` and `ports/`),
   `src/infrastructure/persistence/`, `src/presenters/mcp/` if it has tools, `src/testing/`, the
   module file and `index.ts` (1.1, 1.6).
4. **Domain.** Aggregates, entities and value objects on the shared kernel's bases, domain events
   and domain errors (7.3, 7.7). The context's tables go into a new
   `libs/core/src/database/schema/<context>.schema.ts`, exported from `@storywarden/core/database`,
   with a generated migration (8.1, 8.3).
5. **Ports and adapters.** Each repository port is an abstract class in
   `application/ports/<name>.repository.ts`, its adapter `Drizzle<Name>Repository` in
   `infrastructure/persistence/` (4.2, 8.2). A pinned module's definitions come through a
   `<Context>SystemSource` port; game-systems adds the delegating adapter
   `Registry<Context>SystemSource`, its loader reads the module section, and `ContextPortsModule`
   binds the port (5.3, 5.4). Any other port that another context implements is bound there too.
6. **Commands and queries.** Every write is a command, every read another context or a handler
   asks for is a query, each with its handler next to it (7.7).
7. **Module.** One `@Module` in `<context>.module.ts` (4.1): the port bindings, the handlers, the
   tool classes; imports only the context modules its providers inject from; exports the ports and
   tool classes other libraries inject.
8. **Module spec.** `<context>.module.spec.ts` compiles the module with `Test.createTestingModule`,
   `CqrsModule.forRoot()` and `DatabaseModule.forRootAsync` on an in-memory database, calls
   `init()`, and dispatches a command on the real adapters. A small `@Injectable()` consumer in the
   testing module's `providers` injects every export: `moduleRef.get` also finds a provider the
   module does not export, so only an importer proves the exports, and a missing one fails the
   compile with "Nest can't resolve dependencies" (4.3). The ports another context implements come
   from a `<Context>PortsModule.forSpec(...)` in the library's `testing/` (5.4).
9. **Testing entry point.** `testing/index.ts` exports the adapters and the fixtures other
   projects' specs use, among them an `open<Context>()` that builds the handlers on real buses
   (9.2).
10. **Root module.** Add the module to `PlayModule`'s `imports`, and let `play.module.spec.ts`
    resolve the new providers.
11. **Tools.** Each new tool class goes into `TOOL_PROVIDERS` at its place in the registration
    order, with its tools in `tool-providers.spec.ts`, their fixtures and the `tools/list` snapshot
    (6.2).
12. **Docs.** This document (1.2, 1.4, 2.1, 2.3), `CLAUDE.md` and the `storywarden-architecture`
    skill.

### 5.8 Scope: what a tool call may reach

The session value of a tool call is its scope: a handler that takes an id from the GM refuses an
object of another campaign, and an object of another session where the object belongs to a
session. It answers as it answers a missing id, with the same error or the same empty answer,
except where a new id would collide with another session's (an encounter, travel or rest id, which
is unique across sessions). The context value is trusted (play builds it when it opens the live
session, for the TUI and for the MCP server's connection alike); every id inside a request is not.

| What a tool names                                  | Its scope                | Where the check lives                                                                                                                                                                             |
| -------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a character                                        | the campaign and its pin | `CharacterScope` (characters): a character of another campaign or another module version is not found                                                                                             |
| an owned item, or the owner of items and powers    | the campaign             | the owner through `CharacterScope` (`assertScopedCollectionOwner`); an item of another campaign is not found                                                                                      |
| an encounter entity                                | the session              | `EncounterEntityScope` (characters): an entity belongs to the session that instantiated it (`instantiated_encounter_entities.session_id`)                                                         |
| an encounter to instantiate an entity into         | the session              | `EncounterEntityScope.assertJoinable`, over characters' `SessionEncounters` port, which combat's `CombatSessionEncounters` implements: one no combat started yet, or an active one of the session |
| a combatant's or a resting character's subject     | campaign or session      | `RuntimeSubjectScope` in `start_combat`, `add_combatant` and `start_rest`; an entity may join any encounter of its session until it is removed (`requireActive`)                                  |
| a runtime subject, or an effect by its id          | campaign or session      | `RuntimeSubjectScope` (characters), for the resource, effect, recovery and expiry handlers, whose writes refuse a removed entity (`requireActive`); checks go through `RuntimeSubjectSheets`      |
| an encounter, combatant, travel or rest            | the session              | combat's `CombatSession` aggregate, one per session; a travel or rest id of another session is refused (`StateOfAnotherSessionError`)                                                             |
| a narrative ref, relationship, consequence, thread | the campaign             | `NarrativeRefResolver` (characters through `CharacterScope`) and `NarrativeStateStore`                                                                                                            |
| the outcome event of a narrative influence         | the session              | `EventLogRepository.includes(sessionId, eventId)`                                                                                                                                                 |
| a checkpoint                                       | the campaign             | saved with its campaign and session; `GetCheckpointQuery(campaign, id)` reads the campaign's only, and `load_checkpoint` answers `null` for another campaign's, as for a missing id               |
| a rules section or compendium record               | the pinned module's pack | every rules handler takes the pack id from the pin (`pinnedRulesPackId`); a request cannot name another pack                                                                                      |

The database backs the rule where a row can name its owner: `checkpoints` has `campaign_id` and
`session_id`, and `instantiated_encounter_entities` has `session_id`. An effect, an item or an
entity out of scope answers as a missing one and names no other object: `findScopedEffect` asks
`RuntimeSubjectScope.includes` before it reads further.

Play's host tools (6.5) take no session: their scope is the connection. `choose_campaign` takes
the id of the campaign to play, and it may name any campaign of the data directory, which all
belong to the player; an unknown id answers `Campaign not found: <id>`. `fail_turn` may name a
turn, and fails it only when it is the open session's turn in progress (`Turn <id> is not in
progress` otherwise). Every other host tool works on the campaign the connection chose (its
characters, its templates, its session), and every session tool on the session the connection
opened, so no id a host tool takes reaches another campaign or session. The owner's tools take ids
of that session and campaign only: `explain_turn` a turn, which audit finds only among the
session's turns (an id of another session answers `null`, as an unknown one), and the policy
tools a policy version, which campaigns reads from the campaign's own policy files. Choosing
another campaign switches the session tools to that campaign's session, if the connection opened
one.

---

## 6. MCP tools

Decision, from the spike: **the repo keeps its own `@Tool` decorator, tool registry and tool
contract in `libs/core/src/mcp/`, and the MCP server is a thin wrapper over the MCP SDK on a Nest
application context.** Not `@nestjs/mcp`: version 0.0.5 registers tools only by scanning modules
(no list filtered by availability), orders them by module structure instead of an explicit list,
turns every error that is not an `HttpException` into "Internal server error" (where the GM now
reads "Character not found: nope"), and requires MCP SDK v2. Its `tools/list` output would be
byte-identical, so it can be revisited after its 0.1 release.

### 6.1 Tools are providers in `presenters/mcp/`

Every tool class lives in its context's `presenters/mcp/<area>.tools.ts`, uses `@Tool` from
`@storywarden/core/mcp`, and is an `@Injectable()` provider of its context's module, exported from
it. A tool method takes the parsed input and the call's `SessionContext` (5.5), and maps them to a
command or query (7.2):

```ts
// libs/combat/src/presenters/mcp/combat.tools.ts
@Injectable()
export class CombatTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
    name: 'start_combat',
    description: 'Start a combat encounter and project the initial initiative and slot state.',
    input: startCombatInput,
    output: combatMutationResultSchema
  })
  startCombat(
    input: z.output<typeof startCombatInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new StartCombatCommand(session, input));
  }
}
```

- The input and output schemas are module-level constants, because the method's types name them:
  its parameter is `z.output<typeof xInput>` and its result `Promise<z.output<typeof xOutput>>`,
  written out.
- A tool that reads no input names the parameter `_input`; a tool that needs no session leaves the
  second parameter out. A method without `@Tool` is not a tool.
- A tool that changes nothing says so with `readOnly: true`: it reads state, or computes its
  answer from its input alone. It may log that it was called (`lookup_rules` logs `rules_lookup`),
  but it changes no other row and no file; `export_character_yaml`, which writes the sheet's
  file, writes. A tool that does not say so writes, so a forgotten flag costs an implicit turn,
  never a lost one. A GM's read-only call, the internal GM's or an external GM's, opens no
  implicit turn (7.6), and the MCP server lists the tool with `readOnlyHint: true` (6.3).
- A tool whose write a client should have the player approve, because it can undo a choice the
  owner made or end a session for good, says so with `destructive: true`, and the MCP server lists
  it with `destructiveHint: true` (6.3): the owner's policy changes, `set_campaign_policy` and
  `activate_campaign_policy`, and `end_session_without_wrap_up` (6.5). The two flags exclude each
  other in `ToolOptions`'s type, as
  MCP's `destructiveHint` means something only when `readOnlyHint` is false. A tool that writes
  and does not say so carries no annotation, so MCP's defaults stand; MCP's default for
  `destructiveHint` is true, so leaving it out does not mean "not destructive", and a client that
  follows the spec treats every such tool as destructive. The explicit hint marks these three
  for clients that act only on an explicit flag.
- A tool whose result can be hidden from the players says so with `hidesResult`, a predicate over
  one result that its output schema accepted. The check tools hide a result whose roll or target
  is hidden, the rule that stores its event as `gm_hidden` (`CheckVisibility.ofEvent`). The MCP
  server marks such a result's text for the model only (6.3); the in-process path ignores it.
- `@Tool` is a legacy method decorator (section 10). It records the method on its class's
  prototype when the class is defined, and `SESSION_TOOLS.toolsOf(instance)` binds the recorded
  methods to the instance and lists them in declaration order, a base class's methods first. It
  accepts only a method of type `(input: z.output<I>, session: SessionContext) =>
Promise<z.output<O>>`, or one with fewer parameters; on any other method, one whose second
  parameter is not a session among them, and on a `static` one, `tsc` reports TS1241 at the
  `@Tool` line (`tool.decorator.spec.ts` pins this with `@ts-expect-error` lines).
- **Tool kinds.** A `ToolKind<C>` (`libs/core/src/mcp/tool.decorator.ts`) is one kind of tool: the
  context `C` every tool of the kind takes, and the methods its decorator recorded.
  `toolDecorator(kind)` builds the kind's decorator, which checks the context parameter as `@Tool`
  does, and `createToolRegistryOf(kind, providers, options)` builds a registry of that kind only.
  The contexts' tools are `SESSION_TOOLS` (`@Tool`, `createToolRegistry`); play's host tools are
  `HOST_TOOLS` (`@HostTool`, whose tools take the client connection, 6.5). A registry refuses a
  class without tools of its kind, so a host tool class put into `TOOL_PROVIDERS` fails the
  bootstrap, and TypeScript refuses a tool whose context is not its kind's. A bound tool's
  `invoke`, and a registry's `execute` and `bind`, are function-typed properties, not methods,
  whose parameters TypeScript would check both ways: so neither a kind nor a registry can be read
  as one of a broader context (`ToolKind<CampaignContext>` for `SESSION_TOOLS`), whose callers
  could hand a session tool a context with no session (`tool.decorator.spec.ts` and
  `tool-registry.spec.ts` pin it).

### 6.2 One list fixes the order

`tools/list` returns the tools in registration order, and their names, descriptions and input and
output JSON Schemas are the GM's contract. The order is set in one place:

```ts
// libs/play/src/application/tool-server/tool-providers.ts
/** Every tool class, in registration order; `tools/list` returns their tools in this order. */
export const TOOL_PROVIDERS = [
  DiceTools,
  RulesTools,
  CharacterTools,
  SceneTools,
  OwnedItemTools,
  PowerTools,
  EncounterEntityTools,
  RuntimeStateTools,
  EffectTools,
  RecoveryTools,
  NarrativeStateTools,
  NarrativeInfluenceTools,
  CombatTools,
  ChecksTools
] as const;
```

Within a class, tools register in method declaration order. `PlayModule` provides `ToolRegistries`
with a factory whose `inject` is that list, so a tool class that no module provides fails the
bootstrap instead of the first call. `tool-providers.spec.ts` pins the order: 57 tools with a turn
context, 56 without. It also pins which 14 are read-only; `tool-providers.turn-events.spec.ts`
calls each of those outside a turn and checks that no row changed but the event log, where only
the rules lookup logs. The MCP server lists play's 31 host tools before these 57, in the order of
their own list (6.5). The `tools/list` snapshot
(`apps/mcp-server-e2e/src/__snapshots__/tools-list.json`) sorts the tools by name and pins their
contracts byte for byte; it holds the 88 tools the MCP server serves (5.6).

Adding a tool:

1. Add a method with `@Tool` to the class of its area, with module-level schemas, at the place in
   the class where it should register. A new area is a new `<area>.tools.ts` with its
   `@Injectable()` class, a provider of its library's module, exported from the module and the
   library's `index.ts`, and one entry in `TOOL_PROVIDERS` at its place.
2. The method dispatches a command or query of its context (7.2); add them if they are new.
3. Add the tool's name to the registration order in `tool-providers.spec.ts`, its input and output
   fixture to `libs/play/src/testing/tool-fixtures/`, a call that succeeds to the GM turn of
   `tool-providers.turn-events.spec.ts`, test it in its area's `<area>.tools.spec.ts`, and
   regenerate the `tools/list` snapshot
   (`npx nx e2e @storywarden/mcp-server-e2e -- src/mcp-stdio.spec.ts -u`), then review its diff.

### 6.3 One tool contract for both paths

The registry is the one source of the tools, their order and their contract (input parsing,
output validation, error texts), for both paths:

- `createToolRegistry(providers, options)` (`libs/core/src/mcp/tool-registry.ts`) takes the
  contexts' tool-class instances (`createToolRegistryOf` does the same for another kind, 6.1). It
  refuses an object without `@Tool` methods, checks that names are unique across all the tools,
  available or not, and keeps the tools available with `options` (6.4). Its
  `execute(name, input, context)` knows no session of its own; `bind(session)` binds every tool to
  one session with the `invoke(rawInput)` contract.
- A tool's `invoke` is `invokeTool` (`libs/core/src/mcp/tool-contract.ts`): it parses the input,
  awaits the method, and validates the result against the output schema. Its error texts match
  what the MCP SDK reports for the same failures, so in-process and MCP callers see the same
  errors, and a domain error reaches the GM with its own message. On the MCP path the SDK parses
  the arguments before calling the tool and `invoke` parses them again, so input transforms must
  be idempotent (trimming, turning numeric ids into strings).
- Every schema must convert to JSON Schema: the MCP SDK converts them all for `tools/list`, and the
  in-process adapters send them to their APIs. One type JSON Schema cannot express (`z.bigint()`,
  `z.date()`, a transform inside an output schema) fails the whole `tools/list` call, so
  `tool-providers.spec.ts` converts every tool's schemas with `z.toJSONSchema`.
- **MCP path:** `StdioServer` in `apps/mcp-server` registers each tool of its connection
  (`HostToolRegistries.connect()`, 6.5) in order with its zod schemas on an SDK `McpServer`, a
  read-only tool with the annotation `readOnlyHint: true` and a destructive one with
  `destructiveHint: true` (6.1), and connects the stdio transport (5.6). A session tool runs
  through `GmToolRegistries` on the session the connection opened, so it has the same
  contract as in process. Clients may call a read-only tool without asking the player, and a
  client that acts on an explicit `destructiveHint` asks before a destructive one. The other
  annotations are left at their defaults, `destructiveHint: true` for the other writes among
  them (6.1). A result the tool's `hidesResult` hides (6.1) carries
  `annotations: { audience: ['assistant'] }` on its text content, so a client may keep it from
  the player; `structuredContent` has no annotations. Whether Claude Desktop honours the audience
  is the owner's check (SW-135); either way the GM is told not to reveal hidden results (6.5).
- **In-process path:** the live session's opening builds the session's `AgentToolAccess.tools`
  from the same registry, through the wrapper the MCP path uses,
  `GmToolRegistries.forSession(session)`, so each call is one turn change (7.6), for the internal
  GM's runtime (the OpenAI and Claude adapters) and the scripted runtime in specs.

The MCP SDK is v1. Moving to SDK v2 changes `$schema` in every `tools/list` entry and the SDK's
error texts; it does not depend on Nest.

### 6.4 Availability

`record_narrative_influence` is listed only when a turn context is available. The rule stays on
the tool, as a predicate over the registry's options:

```ts
@Tool({
  name: 'record_narrative_influence',
  description: 'Record a narrative influence explanation linked to the current turn.',
  input: recordNarrativeInfluenceInput,
  output: narrativeInfluenceExplanationSchema,
  isAvailable: ({ turnContextAvailable }) => turnContextAvailable
})
```

The registry asks it once, when it is built. The live session always records the turn in progress
and sets it, and every call of its GM's tools that writes runs in a turn (7.6), the internal GM's
and an external GM's, as the MCP server's session tools do (5.6). An influence recorded in an
implicit turn is discarded when that turn ends without a response, as for any such turn.

### 6.5 Play's host tools for an MCP client

An MCP client's model starts with no campaign and no session. Play's host tools give it the use
cases the TUI's campaign and character commands give the player, and the engine operations a GM
narrates a session through (7.6, 7.8), through play's and the contexts' existing commands and
queries. They live with those use cases, in `libs/play/src/presenters/mcp/`, in their own
registration order, the order a session is played in:

```ts
// libs/play/src/presenters/mcp/host-tool-providers.ts
export const HOST_TOOL_PROVIDERS = [
  HostCampaignTools,
  HostCharacterTools,
  HostSessionTools,
  HostOpeningTools,
  HostTurnTools,
  HostWrapUpTools,
  HostCampaignDraftTools,
  HostOwnerTools
] as const;
```

| Tool                          | Class                    | Read-only | What it dispatches                                                                                                                           |
| ----------------------------- | ------------------------ | --------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_systems`                | `HostCampaignTools`      | yes       | game-systems' `ListInstalledSystemsQuery`                                                                                                    |
| `list_campaigns`              | `HostCampaignTools`      | yes       | campaigns' `ListCampaignsQuery`, each campaign with its latest session                                                                       |
| `create_campaign`             | `HostCampaignTools`      | no        | play's `SetUpCampaignCommand`, as the TUI's facade: an installed module and a name; chooses the campaign                                     |
| `choose_campaign`             | `HostCampaignTools`      | yes       | play's `GetCampaignToPlayQuery`, as the facade's resume: the campaign, its module loaded; chooses it                                         |
| `list_campaign_characters`    | `HostCharacterTools`     | yes       | the campaign's character handle (`CharacterHandles`): `ListCharactersQuery`                                                                  |
| `list_character_templates`    | `HostCharacterTools`     | yes       | characters' `ListCharacterTemplatesQuery`; a file that does not read is listed apart, with an error naming it                                |
| `import_character`            | `HostCharacterTools`     | no        | the character handle: `ImportCharacterCommand`                                                                                               |
| `start_character_draft`       | `HostCharacterTools`     | no        | the character handle: `StartCharacterDraftCommand`; the draft, kept in the handle, names the step's options                                  |
| `answer_character_draft`      | `HostCharacterTools`     | no        | the character handle: `AnswerCreationStepCommand`, then `CreateCharacterCommand` at the last step                                            |
| `open_session`                | `HostSessionTools`       | no        | play's `OpenExternalGmSessionCommand`: a playable character, `StartSessionCommand`, `OpenLiveSessionCommand`; then `GetGmSessionBriefQuery`  |
| `get_play_status`             | `HostSessionTools`       | yes       | nothing: what the connection plays                                                                                                           |
| `end_session_without_wrap_up` | `HostSessionTools`       | no        | play's `EndSessionWithoutWrapUpCommand`: the chosen campaign's open session ends with no wrap-up; refused for a session the connection plays |
| `begin_session_opening`       | `HostOpeningTools`       | no        | play's `GetOpeningKindQuery`, then `BeginSessionOpeningCommand` of that kind                                                                 |
| `record_session_opening`      | `HostOpeningTools`       | no        | play's `RecordSessionOpeningCommand`                                                                                                         |
| `fail_session_opening`        | `HostOpeningTools`       | no        | play's `FailSessionOpeningCommand`                                                                                                           |
| `begin_turn`                  | `HostTurnTools`          | no        | play's `BeginGmTurnCommand`; returns the turn id and the brief's context packet                                                              |
| `complete_turn`               | `HostTurnTools`          | no        | play's `CompleteGmTurnCommand`                                                                                                               |
| `fail_turn`                   | `HostTurnTools`          | no        | play's `FailGmTurnCommand`, of the turn it names or the one in progress                                                                      |
| `begin_session_wrap_up`       | `HostWrapUpTools`        | no        | play's `BeginSessionWrapUpCommand`; a session it finds ended is dropped from the connection                                                  |
| `record_session_wrap_up`      | `HostWrapUpTools`        | no        | play's `RecordSessionWrapUpCommand`, which ends the session; the connection drops it                                                         |
| `fail_session_wrap_up`        | `HostWrapUpTools`        | no        | play's `FailSessionWrapUpCommand`, which ends the session too; the connection drops it                                                       |
| `get_campaign_draft_brief`    | `HostCampaignDraftTools` | yes       | play's `GetCampaignDraftBriefQuery`                                                                                                          |
| `submit_campaign_draft`       | `HostCampaignDraftTools` | no        | play's `SubmitCampaignDraftCommand`; a draft that fails the check fails with the zod issues                                                  |
| `get_owner_audit`             | `HostOwnerTools`         | yes       | audit's `GetOwnerAuditQuery`, as `/audit`: every entry with its turn id                                                                      |
| `explain_turn`                | `HostOwnerTools`         | yes       | play's `ExplainTurnQuery`, as `/explain-turn`: a turn id or `latest`, the default                                                            |
| `get_campaign_policy`         | `HostOwnerTools`         | yes       | campaigns' `GetActivePolicyQuery`, as `/policy show`; the policy by section, so its fields show their paths                                  |
| `diff_campaign_policy`        | `HostOwnerTools`         | yes       | the session's policy, as `/policy diff`: campaigns' `DiffPolicyVersionsQuery`                                                                |
| `set_campaign_policy`         | `HostOwnerTools`         | no        | the session's policy, as `/policy set`: campaigns' `DraftPolicyVersionCommand`; names `SETTABLE_POLICY_PATHS`                                |
| `activate_campaign_policy`    | `HostOwnerTools`         | no        | the session's policy, as `/policy activate`: campaigns' `ActivatePolicyVersionCommand`                                                       |
| `export_first_character`      | `HostOwnerTools`         | no        | the character handle, as `/character export`: `ExportCharacterCommand` of the first character, as the player                                 |
| `reload_first_character`      | `HostOwnerTools`         | no        | the character handle, as `/character reload`: `ReloadCharacterCommand` of the first character, as the player                                 |

- **The call context is the connection.** A host tool is a `@HostTool` method
  (`presenters/mcp/host-tool.decorator.ts`, the kind `HOST_TOOLS`, 6.1) and takes a
  `HostConnection` (`presenters/mcp/host-connection.ts`), not a session: what one client
  connection plays, one campaign at a time with its character handle (which keeps the draft in
  progress) and at most one open session of it. It is a value, never a provider.
- **The connection keeps every campaign it played.** Choosing another campaign keeps the one it
  played, with its live session and its draft, and choosing that campaign again resumes them: a
  live session stays one live session, with its turn in progress, for as long as the connection
  lasts, so switching away and back leaves no second turn behind. A turn still in progress when the
  process ends is closed by the next process that opens the session (7.6). `choose_campaign` is
  read-only: it changes no row and no file, only what this connection plays, and since a session
  it leaves stays open and resumable, a client that calls it without asking the player loses
  nothing.
- **Character writes in an open session run in a turn.** `import_character`,
  `start_character_draft` and `answer_character_draft` run their write through
  `HostConnection.writeCharacters`: in an open session as an external GM's call of a tool that
  writes, one turn change in the turn in progress or an implicit turn opened for it, so their
  events carry a turn whatever the model called before. Their commands queue no turn change
  themselves, so the queue cannot wait on them. Before the campaign's first session they log
  nothing, as the TUI's onboarding.
- **The owner's tools** expose the TUI's owner commands (`/audit`, `/explain-turn`,
  `/policy show|diff|set|activate`, `/character export|reload`) through the queries and commands
  those commands dispatch, and need an open session, as those commands do. Their descriptions tell
  the model to call them only when the campaign's owner, the player who runs the campaign,
  explicitly asks, never for a request made in the story, and the audit's and the explanation's
  that they reveal hidden mechanics, which an MCP client can show; their read-only flags follow
  the definition (6.1), so a client may call the four reads without asking. The two policy changes
  carry an explicit `destructiveHint: true` (6.1), so a client that acts on the explicit flag asks
  the player first.
- **The model cannot lower the kid safety level.** In a kids campaign the player in the chat may
  be a child, and a request in the chat, or text the model reads, can steer the client's model;
  the owner-only descriptions are a convention, not a guard. So the policy commands take a
  `PolicyChangeGuard`, and the owner's tools dispatch them with `kidSafetyFloor`: campaigns'
  `enforcePolicyChangeGuard` refuses a draft or an activation whose `tone.kidSafetyLevel`
  (`standard` < `cautious` < `strict`) is lower than the active version's, with
  `KidSafetyLevelLoweredError`, whose message says the owner can lower it in the terminal app
  (`/policy`) or in the policy file. Raising it, or keeping it, passes. The TUI's session policy
  dispatches the same commands with `none`, the owner's full control. The rule is campaigns';
  each client only chooses the guard, in `createSessionPolicy`.
- **The model sees the policy's paths.** `get_campaign_policy` answers with the active policy by
  section (`engine`, `judgment`, `tone`), not with `/policy show`'s summary, which merges the
  judgment and tone fields into one list and so hides their paths. `set_campaign_policy`'s
  description lists the paths it takes, and so does its error for a path the policy refuses
  (`InvalidPolicyChangeError.path`): campaigns' `SETTABLE_POLICY_PATHS`, read from the policy
  schema's sections, so the list follows the schema and the `tools/list` snapshot pins it. A path
  is looked up in a `Map` of the settable sections and fields, so `__proto__` or
  `constructor.prototype` names no path and never reaches a prototype. A value that is not YAML,
  or that the schema refuses for its path, fails with `InvalidPolicyChangeError`'s value variant
  (`path` null), in the TUI's `/policy set` as in the tool: its message names the path and the
  values the path takes, `acceptedPolicyValues`, read from the schema (an enum's options,
  `true or false`, a section's fields), and the parser's or the schema's error is its `cause`. A
  path no change may set is refused before its value is read.
- **The owner's reads and policy changes open no turn.** They run through
  `HostConnection.runOwnerCall`, on `TurnChanges.runWithoutImplicitTurn`: one turn change of the
  session, after the calls queued before it and in the turn in progress if there is one, but
  outside a turn in none, as a read-only session tool's call, and refused once the session ended.
  A policy change holds nothing a turn would hold: campaigns logs its `policy_change` in no turn,
  because the owner changes the policy between turns and an activated version applies from the
  next turn on, so an implicit turn opened for it would hold only its own `implicit_turn_opened`
  and tell the audit the GM ran mechanics outside a turn. The character export and reload are
  character writes that log in the turn in progress, so they run through
  `HostConnection.writeCharacters`, in a turn, as the other host character writes do.
- **`HostToolRegistries.connect()`** makes a new connection and returns its tools: the host tools
  bound to it, then every session tool of `ToolRegistries`, bound to the session the connection
  opened. The caller holds the returned registry for as long as the connection lasts, the MCP
  server's `StdioServer` for its stdio client (5.6). Names are unique across both lists.
- **Session tools are always listed** (the owner's decision: Claude Desktop ignores
  `tools/list_changed`). Called while the connection has no open session, one fails with
  `No session is open: call open_session first.`; a character or session host tool called before a
  campaign is chosen fails with `No campaign is chosen: call create_campaign or choose_campaign
first (see list_campaigns).` Errors name the listing tool that helps: `see list_systems` for a
  system that is not installed, `see list_character_templates` for an unknown template.
- **Session tools run as an external GM's.** `open_session` opens the session for an external GM,
  and the connection keeps the session's `GmToolRegistries.forSession(session)` tools: a session
  tool that writes, called outside a turn, runs in an implicit turn, a read-only one in none
  (7.6). So combat changes and `record_narrative_influence` work over MCP, and combat's no-turn
  refusal (7.6) cannot happen there, as it cannot for the internal GM. `open_session` called
  again returns the session the connection has open, so its turn in progress stays, once it
  checked that the session is still open; one that ended elsewhere is dropped and the campaign's
  next session opens.
- **Host tools never run through the GM's wrapper.** Their commands queue turn changes of
  the session themselves (opening a session, and the turn, opening and wrap-up tools), which
  would wait forever for the queued call that sent them (7.6). They are not in `TOOL_PROVIDERS`,
  which is all the wrapper serves, and they are another kind of tool: a registry of the contexts'
  tools refuses them (`tool-providers.spec.ts`), and `host-tool-registries.spec.ts` checks that
  no host tool call reaches the wrapper.
- **A session that ended** refuses every external GM call. When a tool that plays the open
  session fails and the session's row says it is closed, the connection drops the session and the
  tool answers `Session <id> has ended: call open_session to open the campaign's next session.`
  Every session tool and every host tool that works on the open session (the opening, turn and
  wrap-up tools, the character writes in a session, the draft tools and the owner's tools) runs
  through that one handling, `HostConnection.runInSession`. A status lookup that fails itself
  leaves the tool's own error.
- **Two connections on one session are not supported.** One application context may serve several
  connections, but two that open the same session would each hold a live session of their own,
  with a turn of their own, and their turn changes would not wait for each other; neither does one
  session played from the TUI and an MCP client at once (7.6, SW-140 tracks a guard). Stdio carries
  one connection per process.

**The protocol.** The client's model is the session's GM (7.6), and the host tools are how it
drives the engine: open the session, narrate the opening (`begin_session_opening`, then
`record_session_opening`), and for each player message begin a turn with the message, run the
mechanics with the session tools and complete the turn with the narration, then wrap up
(`begin_session_wrap_up`, then `record_session_wrap_up`). Each step's failure has its tool. The
protocol text (`GM_PROTOCOL`, `presenters/mcp/gm-protocol.ts`) says this, names the tools, and
adds the rules the engine holds: a write outside a begun turn runs in an implicit turn, which the
next begin, record or fail ends; an influence recorded in an implicit turn is discarded then; the
policy in each brief's context packet replaces the one in the standing instructions; a message
asking to stop goes straight to the wrap-up, with no turn; hidden results are for the GM alone; a
begin refused because a turn or step is in progress needs that one ended first, and a turn or an
opening an earlier chat left is failed, since the model never saw it; and a new chat picks up from
the stored turns, after `open_session`. `begin_turn` and `begin_session_opening`, which a model
may call first in a chat, end their descriptions with `GM_INSTRUCTIONS_REMINDER`: the
instructions come from `open_session`, called at the start of every chat and again when they are
gone, and a hidden result is never revealed. Tool descriptions stay in the client's context when
a new chat never called `open_session` (Claude Desktop runs one server for every chat, so the
session is open already) or a long chat lost its result.

- **Standing instructions arrive in tool results, once.** Claude Desktop drops a server's
  `instructions` (`docs/claude-desktop-extension.md`), and MCP mode relies on tools only. So
  `open_session` returns, every time it opens or picks up a session, `gm`: the protocol, the
  standing instructions and the locale, from play's `GetGmSessionBriefQuery` (the GM contract, the
  play mode, the campaign's and the module's contract, narration and rulings prompts, the module's
  resolution profiles with the arguments each takes, the engine policy and the policy summary:
  exactly the instructions of every turn's brief,
  `buildGmTurnInstructions`), and `story`: the session's recap and recent dialogue. Calling it
  again for the open session changes nothing and returns them again, which the protocol tells a
  model that lost track of them.
- **A turn's brief carries only the session's state.** `begin_turn` returns the turn id and the
  brief's context packet (rules, scene, combat, narrative, party, recap, dialogue and the live
  policy), not its instructions: the client keeps the chat, so the instructions `open_session`
  returned are still in it, and repeating some kilobytes per turn would only fill the client's
  context. The packet carries the active policy, so a policy changed mid-session (the owner's
  `activate_campaign_policy`) reaches the next turn, and the protocol says the packet's policy
  replaces the one in the instructions. The opening's and the wrap-up's briefs keep their instructions (`lifecycleBriefSchema`):
  they add the module's opening or wrap-up prompt to the standing ones, and come once per session.
  The context packet is declared loosely (`contextPacketSchema`), so it adds nothing to
  `tools/list`.
- **The opening's kind is the engine's.** `begin_session_opening` asks `GetOpeningKindQuery`, as
  the TUI's facade does: `resume`, a briefing before the player's next move, once an opening of
  the session completed, `new_session` before.
- **The wrap-up ends the session, so the connection drops it.** After a recorded or failed
  wrap-up, and when `begin_session_wrap_up` finds the session ended or its brief unbuildable, the
  connection drops the session; every session tool then names `open_session`, which opens the
  campaign's next session.
- **A session that keeps failing to open ends without a wrap-up.** A session that `open_session`
  starts stays open when its opening fails, so the next call tries it again, and one whose own
  data breaks the opening fails every time. `end_session_without_wrap_up` ends the chosen
  campaign's open session through play's `EndSessionWithoutWrapUpCommand`, the use case the TUI's
  `/campaign end-session` runs without a live session: campaigns' `EndSessionCommand` closes the
  session and logs `session_ended_without_wrap_up`, for the owner's audit and in no turn, in one
  transaction, so the entry exists exactly when the session ended; nothing is narrated, and a
  session that closed since it was read answers that there is no open session. A session the
  connection plays is refused, with the error naming `begin_session_wrap_up`: its live session
  may hold a turn or a step in progress, and a wrap-up ends the session whether or not it
  succeeds. The GM protocol does not name the tool: the protocol is about driving a session, and
  this tool is the owner's way out when no session opens, which its description says.
- **Continuity across chats.** Storywarden keeps no chat of its own in MCP mode. A new chat (in
  Claude Desktop, one server process serves every chat) picks the session up with `open_session`,
  whose `story`, and then the resumed opening's brief, come from the stored turns.
- **Hidden results are hidden by convention.** A client may show the player every tool call and
  result, so the protocol tells the GM never to reveal a hidden roll, a hidden target or
  `gm_hidden` state. The server also marks a hidden result's text copy for the model only (6.3),
  but the MCP SDK requires the structured copy (`structuredContent`) of a tool with an output
  schema, and that copy takes no annotations, so the same result also goes out unmarked: a client
  keeps it from the player only if it shows neither copy (the owner's check, SW-135, looks at
  both). Visibility stays persisted as before, for `/audit` and `/explain-turn`. Only the TUI keeps
  hidden rolls secret.
- **Campaign drafts** follow 7.8: the brief, then the submission with the theme passed back and
  the draft as any object, so the handler's check, not the SDK's, answers a wrong one; its zod
  issues reach the model (`formatParseError(error.cause)`), the owner keeps the one message. Both
  need an open session, because the submission logs `campaign_drafted` there, outside any turn, as
  the TUI's `/campaign draft` does.
- **The server's `instructions` are a copy.** `StdioServer` sends `HOST_SERVER_INSTRUCTIONS`: how
  to start (campaign, character, `open_session`), then the protocol, for the clients that read
  them.

`host-tool-registries.spec.ts` pins the host tools' order and which of them are read-only; each
class has its `host-<area>.tools.spec.ts`, on a `PlayModule` context with no AI provider and one
connection (`openHostConnection` in play's `testing/`, `openPlayingHostConnection` for one whose
session is open). `apps/mcp-server-e2e/src/host-mode.spec.ts` calls the owner audit over stdio and
finds a hidden check with its turn id.

---

## 7. CQRS and the domain model

Every context is on CQRS with `@nestjs/cqrs`: every write is a command, every read that a handler,
a tool or another context asks for is a query, each with its handler, and the domain rules live in
aggregates, entities, value objects and stateless domain functions. 7.1 to 7.6 give the shape;
7.7 holds the conventions in detail, with the aggregates of each context.

### 7.1 Layout and naming

```
libs/combat/src/
  application/
    commands/   start-combat.command.ts, start-combat.handler.ts, ...
                combat-changes.ts          the collaborator the fourteen handlers share
    queries/    get-combat-state.query.ts, get-combat-state.handler.ts
    ports/      combat-state.repository.ts, combat-session.repository.ts, combat-system-source.port.ts
    combatant-remover.ts                   implements characters' CombatantRemoval port
    combat-session-encounters.ts           implements characters' SessionEncounters port
  domain/
    events/       combat-started.event.ts, ...
    read-models/  combat-snapshot.read-model.ts
    combat-session.ts   the aggregate root
    encounter.ts, combatant.ts            entities inside it
    active-encounter-not-found.error.ts, ...
```

- A command or query handler sits next to its command or query, in the same folder. An event
  handler would sit in `application/event-handlers/`, named after its event; none exists (7.5).
  The module lists handlers in its `providers` directly; no handler arrays in `index.ts`.
- A collaborator that several handlers of one folder share sits in that folder, named for what it
  does (`combat-changes.ts`, checks' `append-resolution.ts`, combat's `queries/read-combat-snapshot.ts`).
  A service that handlers of several folders or another context share sits in `application/`
  (`recovery-state.service.ts`, `runtime-subject-scope.ts`).
- Commands extend `Command<TResult>` and queries `Query<TResult>` from `@nestjs/cqrs`, with readonly
  constructor fields. The first field is the `CampaignContext` or `SessionContext`.
- Names: `<Verb><Noun>Command`, `<Verb><Noun>Handler`, `Get<Noun>Query` (or `List<Noun>Query`),
  `<Noun><PastVerb>Event`. Examples: `ResolveCheckCommand`, `ResolveCheckHandler`,
  `CheckResolvedEvent`.

### 7.2 Tools dispatch through the buses

A tool injects `CommandBus` or `QueryBus` and holds no logic: its schema parses the input, the
method maps the input and the call's session to a command or query, dispatches it and returns the
bus's promise, whose result the registry validates against the output schema (6.1). Every tool
class dispatches, `DiceTools` too: `roll_dice` draws its seed and logs the roll, so it dispatches
`RollDiceCommand`.

The same holds for play's facade and handles: `StorywardenService`, the session handle and the
campaign characters handle dispatch the commands and queries of play and the other contexts, so
their operations return promises.

### 7.3 Handlers, aggregates and events

A command handler reads what the write does not depend on, then loads the aggregate through its
repository port, calls one domain method and saves it inside one synchronous segment, and commits
the aggregate's events after the transaction:

```ts
// libs/combat/src/application/commands/combat-changes.ts, shortened
run(session: SessionContext, change: CombatChange): Promise<CombatMutationResult> {
  return promiseTry(() => {
    const definitions = pinnedCombatDefinitions(this.systems, session);
    const { combat, result } = this.transactions.run(() => {
      const loaded = this.publisher.mergeObjectContext(this.sessions.load(session.sessionId));

      change(loaded, definitions);

      return { combat: loaded, result: this.commit(session, loaded, definitions) };
    });

    combat.commit(); // after the transaction committed
    return result;
  });
}
```

- Save first, commit after the transaction: nothing reacts to a change that rolled back.
- Every write that must succeed or fail with the command (audit entries included) happens inside
  the transaction, in the handler or the repository, never in an event handler.
- Domain errors are classes in `domain/` (`*.error.ts`) whose messages are the texts the GM and
  the player read.
- Aggregates change state only through `apply(event)` and `protected on<EventName>()` methods.
  The bundles keep class names (section 10), because `apply` finds `on<EventName>` by the class
  name.
- Every aggregate other than combat's stores its state, not its events, and publishes domain
  events. Combat stores its events (7.4).

### 7.4 Event-sourced combat

- **Aggregate:** `CombatSession` (`libs/combat/src/domain/combat-session.ts`), extending
  `VersionedAggregateRoot` from `@storywarden/shared/domain`, with `Encounter` and `Combatant` as
  entities and the session's travels and rests as records inside the root. Not `Encounter` as the
  root: progression records are numbered per session, and time, travel and rest records share that
  sequence with encounter records, so the stream is the session. A combat command reaches only its
  own session's encounters.
- **Events:** one event class per progression record kind, one to one (`combat_started` →
  `CombatStartedEvent`; `turn_started` → `CombatTurnStartedEvent`, because a bare "turn" names the
  GM's turn in audit), each carrying the `sessionId`. The progression records are the event store
  and the whole truth of combat: loading a session replays its records alone and never reads the
  read model, so the read model can be rebuilt from them.
  `infrastructure/persistence/progression-event.mapper.ts` maps records to events and back.
  Loading a session reads every record strictly, so a record that no longer matches its kind fails
  every combat command of its session.
- **Version and concurrency:** the version is the session's last sequence number.
  `ProgressionRepository.appendBatch` takes `afterSequence`, the version the change was decided on,
  and throws `StaleCombatSessionError`, appending nothing, when the session moved on.
- **Persisting:** in the repository's `save()`, not in a custom event publisher, because
  transactions are synchronous and explicit (section 8). `DrizzleCombatSessionRepository.save`
  appends the new events as records and writes the rows of the projected state those events
  change, in one transaction (`writeReadModelChanges`, the rows mapped by
  `combat-session.mapper.ts`). A combatant is one upsert, so a roster change touches only the
  combatants it changes; a detachment rewrites its encounter's roster, which deletes the detached
  combatants with their action slots. The upserts of encounters, travels and rests carry
  `WHERE <table>.session_id = excluded.session_id`, so a conflict never updates another session's
  row.
- **Read model:** the projected state tables, read through `CombatStateRepository`, are the read
  model. The repository updates them in the same transaction as the append, so a tool reads its own
  writes; `get_cadence_state` and the GM's context packet ask `GetCombatStateQuery`. What a session
  cannot see in its own stream it reads from the read model inside the change's transaction:
  `start_combat` refuses an encounter id that any session's encounter has, and `set_travel_pace` and
  `start_rest` refuse a travel or rest id of another session (`StateOfAnotherSessionError`).
- **Side effects** of time advance, rounds and rest completion (effect expiry, recovery) run inside
  the same transaction, after the save and in record order, through `ProgressionSideEffects`: an
  application service, not a domain service, because it calls characters' `CharacterEffectExpiry`
  and `RecoveryStateService`, which a domain may not inject. Not in a saga: sagas are asynchronous
  and cannot share the transaction. Characters' changes made this way publish nothing, because
  combat's transaction is still open; combat's own events record the progression that caused them.
  Time passing counts down the effects of every subject characters' `RuntimeSubjectScope.listActive`
  names: the campaign's characters in scope, then the session's active encounter entities, in
  combat or not, since an entity belongs to the session, not to combat (2.2). A removed entity is
  skipped; its runtime state was discarded with it. A round counts down the effects of its
  encounter's combatants, characters and entities alike. A completed rest's recoveries reach only
  its resting characters: `start_rest` takes only character subjects.
- **One flow per change:** the fourteen command handlers run their change through `CombatChanges`:
  the definitions, then, in one synchronous `TransactionRunner.run`, load, the aggregate's method,
  save, the side effects, the `progression_committed` audit entry and the snapshot, then the
  events published after the commit (7.3).

Characters' removal of an encounter entity (`RemoveEncounterEntityCommand`) is the one change of
combat that starts in another context. It removes the entity's combatants through the
`CombatantRemoval` port, inside the removal's transaction: `CombatantRemover` loads the call's
session, `CombatSession.detachSubjectCombatants` applies one `CombatantsDetachedEvent` for each
encounter of the session the entity has combatants in, with those combatants and whether the active
place was emptied, and the save appends each as a `combatants_detached` record of the turn the
handler read for the removal (5.5), the turn of its audit entry too. An entity may join encounters
other than the one it was instantiated into, so the removal reaches every encounter of the session,
ended ones too, since the entity leaves every roster. The combatants leave the roster without a
trace, an active one leaves the active place empty and the turn number as it is, and a combatant
that joins again with one of their ids does not get the place back. The removed entity itself
cannot join again: `start_combat` and `add_combatant` refuse it before anything is written
(`RuntimeSubjectScope.requireActive`), while a stored combat whose records name it still replays,
since replaying runs no handler. A removal outside a turn that
would detach a combatant is refused before anything is written, as every combat change is
(`libs/play/src/context-ports.module.spec.ts` drives it through both contexts). The removal's audit
entry is characters' `encounter_entity_removed`, which names the combatants, so the remover appends
no `progression_committed` entry; it publishes nothing either, because the characters transaction is
still open, and characters' own events record the removal.

`VersionedAggregateRoot` (`libs/shared/src/domain/versioned-aggregate-root.ts`) has `version`,
the position of the last event it replayed, and `loadFromHistory(history)`, which replays recorded
events through the `on<EventName>` methods without recording or publishing them. `apply` never
publishes (`autoCommit` stays off): the repository saves the events first, and `commit()`
publishes them.

### 7.5 Domain events and the audit event log

The audit event log is a product feature (visibility, `/audit`, turn explanations), not an event
bus. The rules:

- **Audit appends are explicit, inside the command's transaction**, through audit's
  `EventLogRepository`, with `session.turn` as their turn, read at the append (5.5). Every
  context appends to it directly, and so do play's handlers (`player_input` and `gm_response` in
  the GM turn, the `session_opening_*` and `session_wrap_up_*` entries, `campaign_drafted`).
  Campaigns' `EndSessionCommand` logs the entry its caller hands it in the transaction that closes
  the session, such as play's `session_ended_without_wrap_up`. Play
  reads it directly too, for the recent dialogue and the checkpoint labels of the GM's context
  (the newest events of their kinds, `EventLogRepository.listLatest`, whatever came between
  them), for whether a session's opening completed (`GetOpeningKindQuery`), and for a step
  an earlier process left begun (`EventLogRepository.findLatest`, 7.6). A command dispatched to
  audit could not share the caller's transaction, so the event log is a shared port, not a
  command.
- **Every append states its visibility and its turn.** `append` takes `{ visibility, turn }` as
  one required options object, so a new handler cannot forget the turn: it passes
  `session.turn`, which holds the turn in progress if there is one. Only an event that by its
  nature belongs to no turn writes `turn: undefined`: the session's opening and wrap-up, which run
  outside any GM turn, with the entries that close one an earlier process left begun, the end of
  a session without a wrap-up, which no live session plays, and the owner's policy changes and
  campaign drafts, made between turns. A
  GM's call of a tool that writes outside any turn, an external GM's or the internal GM's in the
  opening and the wrap-up, opens an implicit turn first, so no event of such a tool lacks one. A
  read-only tool opens none (7.6): the one entry a read-only tool logs, `rules_lookup`, records a
  read and changes nothing, so outside a turn it carries no turn. No other tool event may lack a
  turn that way.
  `tool-providers.turn-events.spec.ts` in play calls every tool in one GM turn and checks that every
  event they append carries that turn; a tool it does not call fails it. Its second scenario calls
  every read-only tool outside a turn: only `rules_lookup` is logged, with no turn, and no other
  row changes.
- **The engine draws every roll, and logs it with its seed.** No tool input takes a seed. The
  resolution handlers and `RollDiceHandler` draw each roll's seed from checks' port `DiceSeeds`,
  which `ChecksModule` binds to `CryptoDiceSeeds` (`randomInt` from `node:crypto`), and the domain
  rolls from it (`DiceExpression.roll(seed)`). A roll keeps its seed and the version of the
  algorithm that rolled it (`rollAlgorithm`, `domain/roll-algorithm.ts`), and the two replay the
  same dice. Every new roll uses version 2, splitmix32 from a mixed seed with each face drawn
  without bias (`domain/seeded-random.ts`). Version 1, the fraction of 10000 × sin(n), favoured the
  lowest and the highest face; it stays only to reproduce the rolls stored with it, which carry no
  `rollAlgorithm`. `resolution_resolved` carries each roll with its seed and algorithm, with the
  visibility of its roll and target. A free roll (`roll_dice`) appends `dice_rolled` (the notation,
  the seed, the algorithm, the dice and the total) as `owner_audit`: it has no visibility of its
  own, as the GM decides what of it the story shows. The tools' results leave the algorithm out,
  and the owner audit lists the stored rolls in full. Both events carry the turn, so `roll_dice`
  writes, and an external GM's call of it outside a turn opens an implicit turn. Audit names the
  two kinds (`RESOLUTION_RESOLVED` and `DICE_ROLLED` in
  `domain/roll-events.ts`), which checks appends, because the owner audit lists every roll (next
  rule). Specs fix the seeds by overriding the port (`FixedDiceSeeds`); no option, flag or
  environment variable of an app does. `DiceExpression.parse` refuses notation outside its
  limits, 1 to 100 dice, 2 to 1000 faces and a modifier from -1000 to +1000 (`DICE_COUNT_LIMIT`,
  `DICE_FACES_LIMIT`, `DICE_MODIFIER_LIMIT`), before a seed is drawn, so a refused roll logs
  nothing and no roll writes an unbounded event; `roll_dice`'s description states the limits
  from the same constants.
  It reads spaces around the modifier's sign and around the whole notation, as the compendium
  writes `1d6 + 2`, and checks the limits on the notation without them, which the roll keeps:
  `roll_dice`'s result and its `dice_rolled` event say `1d6+2` however the GM wrote it.
- **`/audit` and `/explain-turn` list one owner audit.** `ownerAuditOf` merges the structured
  explanations with the events that no explanation covers and the owner audit lists
  (`isInOwnerAudit`): every roll (`ROLL_EVENT_KINDS`), whatever its visibility, with its seed, so a
  check the GM rolled again until it passed shows, and every other non-public event. Newest first;
  other public events stay out. The owner audit applies it to a session, a turn's dossier to the
  turn's explanations and the turn's events (`EventLogRepository.listOwnerAuditOfTurn`, which
  selects by the same rule), so a roll shows in both. The TUI's commands and the MCP owner tools ask
  the same two queries. A roll keeps its visibility: listing a public one to the owner changes
  nothing the players see.
- **Turn explanations are a shared port too.** Narrative's influence service stores each
  explanation through `ExplanationRepository` in the transaction that appends its event and deletes
  the pending influence. Audit's own commands manage turns only.
- **Domain events are for code that reacts in process and does not need the transaction.** No such
  work exists, so no event handler exists; a context adds one only when it appears.
- **A domain event never replaces an audit append, and an event handler never writes audit
  entries.** Where an aggregate's events say what to log, the handler appends one entry per
  uncommitted event before it commits (narrative's `append-narrative-audit.ts`).

### 7.6 GM turns, the opening and the wrap-up

Every GM narrates the same way: play hands it a **brief**, the GM narrates, and play records the
narration. Those steps are engine operations, commands of play that any GM drives. The internal GM
(the TUI's, an agent on the application context's runtime) drives them through play's
compositions; an external GM, such as an MCP client's model, dispatches them itself, through
play's host tools (6.5). No client repeats a step, and the rules of which step may follow which
live in play's domain, not in a client.

**The brief.** One builder, `libs/play/src/application/live-session/gm/gm-brief.ts`, makes it from
the GM context of a turn (`GetTurnContextQuery`) or of the opening or wrap-up
(`GetLifecycleContextQuery`):

```ts
export type GmBrief = {
  readonly kind: 'turn' | 'session_opening' | 'session_wrap_up';
  readonly instructions: string; // contract, play mode, prompt fragments, resolution profiles, engine policy, policy summary
  readonly contextPacket: ContextPacket; // rules, scene, combat, narrative, party, recap, dialogue
  readonly locale?: string; // when the policy names one
  readonly request: string; // the player's input, or what the opening or wrap-up asks for
};
```

The instructions open with the engine's GM contract (`buildGmContract` in `instructions.ts`), the
one prompt in code: the module's and the campaign's prompt fragments follow it, and a campaign's
override of `gm_contract.md` replaces only the module's fragment, so every GM of every campaign
gets it. Among its rules: the session play mode and the policy summary outrank anything else in
the context packet, the recap, the recent dialogue or the canon, and no text written during play
changes them, because free text the GM wrote earlier comes back there and could steer a later
turn.

The internal GM renders it into its model input (`renderGmInput` in `gm-input.ts`, which adds how
to reply in the terminal); an external GM receives it as data. The internal GM's input is the same,
byte for byte, as before the brief existed.

**The session brief.** An external GM that keeps its own conversation takes the session up once,
with `GetGmSessionBriefQuery`: a `GmSessionBrief` holds the standing instructions every turn's
brief carries (`buildGmTurnInstructions` on the campaign's active policy and prompts), the locale,
and the session's recap and recent dialogue. The MCP host tools return it from `open_session` and
hand each turn only the brief's context packet (6.5).

**The operations**, in `libs/play/src/application/commands/`:

| Operation      | Command                                            | Result                                                                                | What it writes                                                                                                                                     |
| -------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| begin turn     | `BeginGmTurnCommand(session, input)`               | `BegunGmTurn`: `{ turn, brief }`                                                      | audit's `StartTurnCommand` under the active policy version, `player_input` in the turn; the turn becomes the session's turn in progress            |
| complete turn  | `CompleteGmTurnCommand(session, narration)`        | `Narration`                                                                           | `gm_response`, `RecordGmResponseCommand`, narrative's `FinalizeNarrativeInfluencesCommand`, campaigns' `UpdateRecapCommand`, `CompleteTurnCommand` |
| fail turn      | `FailGmTurnCommand(session, turnId?)`              | nothing                                                                               | `FailTurnCommand`, `DiscardNarrativeInfluencesCommand`                                                                                             |
| begin opening  | `BeginSessionOpeningCommand(session, openingKind)` | `GmBrief`                                                                             | `session_opening_started`; the opening, of its kind, becomes the session's begun step                                                              |
| record opening | `RecordSessionOpeningCommand(session, narration)`  | `Narration`                                                                           | `session_briefing_generated` and `session_opening_completed`, with the begun kind, in one transaction                                              |
| fail opening   | `FailSessionOpeningCommand(session, reason)`       | nothing                                                                               | `session_opening_failed`                                                                                                                           |
| begin wrap-up  | `BeginSessionWrapUpCommand(session)`               | `BegunSessionWrapUp`: `already_ended`, `wrap_up_failed` or `{ kind: 'begun', brief }` | `session_wrap_up_started`, and the wrap-up becomes the begun step; nothing for a closed session                                                    |
| record wrap-up | `RecordSessionWrapUpCommand(session, narration)`   | `SessionWrappedUp`: `{ kind: 'wrapped_up', wrapUp }`                                  | `session_wrap_up_completed`, then campaigns' `EndSessionCommand`                                                                                   |
| fail wrap-up   | `FailSessionWrapUpCommand(session, reason)`        | nothing                                                                               | `session_wrap_up_failed`, then `EndSessionCommand`: a wrap-up ends its session whether or not it succeeded                                         |
| implicit turn  | `OpenImplicitTurnCommand(session, tool)`           | `TurnMetadata`                                                                        | `StartTurnCommand`, `implicit_turn_opened`; only inside a tool call's turn change (below)                                                          |

When the brief cannot be built, no step begins. Beginning a turn starts the turn and logs the
input first, because the brief's recent dialogue carries the input, and fails that turn. Beginning
the opening logs `session_opening_failed` after its `session_opening_started` and rejects.
Beginning the wrap-up logs `session_wrap_up_failed` after its `session_wrap_up_started`, ends the
session and answers `wrap_up_failed`, because a wrap-up ends its session whether or not it
succeeds. A completion that fails marks the turn failed: one that fails before its
`gm_response` discards the turn's pending influences, one that fails after keeps them for the next
session opening to drain. A record or a failure ends the begun step; recording the opening uses
the kind it was begun with. The opening's and the wrap-up's entries carry no turn (7.5). Audit
starts no turn in a session that ended (`Cannot start turn for session <id>: the session has
ended`), so neither a begun nor an implicit turn opens there.

**The compositions of the internal GM.** They are command handlers, not sagas, because their steps
run in order and a failure must reach the caller:

- `PlayTurnHandler`: `BeginGmTurnCommand`, the GM's `runTurn(brief)` while the turn is in
  progress, so every tool event carries it, then `CompleteGmTurnCommand`. A GM run that fails runs
  `FailGmTurnCommand` for that turn as best-effort cleanup and rethrows the original error.
- `NarrateOpeningHandler`: `BeginSessionOpeningCommand`, the GM's `runLifecycle(brief)`, then
  `RecordSessionOpeningCommand`; a narration or record that fails runs
  `FailSessionOpeningCommand` as best-effort cleanup and is rethrown.
- `WrapUpSessionHandler`: `BeginSessionWrapUpCommand`, which answers `already_ended` for a closed
  session and `wrap_up_failed`, with the session ended, when the brief cannot be built;
  `runLifecycle(brief)`, then `RecordSessionWrapUpCommand`, which ends the session. A narration or
  record that fails runs `FailSessionWrapUpCommand`, which ends the session all the same, and the
  result is `wrap_up_failed`. So the session closes whether or not the wrap-up succeeds.

Each write is a command with its own synchronous segment, or an audit append; the compositions
carry across their awaits only what the steps returned. The GM's run is no turn change, so no
model call ever holds the queue below. The GM's tools run in process on the live session's value,
each call a turn change as an external GM's is (`GmToolRegistries`, below), so their events carry
the turn in progress without the GM passing it on (5.5): the turn the GM began, or, for a tool that
writes during the opening or the wrap-up, an implicit turn, which the step's record or failure
ends.

**What a live session has in progress** lives in `LiveSessionRuntimes`, keyed by the live
session's value (5.2), next to the session's internal GM, which a session an external GM drives
does not have (`OpenLiveSessionCommand` with `gm: 'external'`). It is a `SessionProgress`
(`libs/play/src/domain/session-progress.ts`): the turn in progress, an `ActiveTurn` that is a
**begun turn** (which holds the player's input and its event id for its completion) or an
**implicit turn**, and the **begun step** of the opening or the wrap-up (`LifecycleStep`). The
session value's `turn` reads the turn. Play's domain holds the rules, with the errors in
`GmTurnError`, `LifecycleStepError` and `SessionEndedError`:

- a begun turn or a begun step refuses beginning a turn, the opening or the wrap-up: the GM ends
  it first (`Turn <id> is still in progress: complete or fail it first`,
  `The session's opening is in progress: record or fail it first`);
- recording or failing a step needs that step begun
  (`The session's wrap-up was not begun: begin it first`), and a begun turn refuses it;
- beginning the opening, recording a wrap-up, submitting a campaign draft, and an external GM's
  read-only call outside a turn, need the session still open (`Session <id> has ended`); a turn's
  begin needs it too, which audit checks when it starts the turn;
- a begun wrap-up always ends its session: a turn cannot begin while it is begun, and both its
  record and its failure end the session. A way back, for an external GM whose player is not done
  yet, would be a command of its own that ends the step and keeps the session, not a change to the
  failure. The one exception is a wrap-up an earlier process left begun: opening the session again
  closes it with `session_wrap_up_abandoned`, and the session stays open (below);
- completing needs a begun turn, because the narration answers the player's input
  (`No turn was begun with the player's input: begin a turn first`);
- failing needs a turn in progress, begun or implicit (`No turn is in progress`), and only the
  named one when the caller names it (`Turn <id> is not in progress`);
- beginning a turn, and beginning, recording or failing a step, ends an implicit turn in progress
  first.

**Changes run one at a time.** The MCP SDK runs concurrent requests at every `await`, and a model
may call several tools at once. A handler that reads what is in progress, awaits its writes
through audit's commands, then replaces it, could interleave with another one and start two turns,
or end a turn while a tool call still writes into it. So every such change runs as a turn change:
`TurnChanges` (`libs/play/src/application/live-session/turn-changes.ts`) queues it on the
session's runtime (`LiveSessionRuntimes.changeTurn`), after the changes queued before it, and
hands it what is in progress then. `beginning` adds the rules of a begin, `endingStep` those of a
record or failure, `runToolCall` runs a tool call of the session's GM (below), and
`runWithoutImplicitTurn` a change that holds nothing a turn holds: a read-only call, or an owner's
policy change, which campaigns logs in no turn (6.5). A change that
fails does not hold up the next, and a session value no live session opened rejects. A queue
rather than one synchronous segment, because the turn row is written through audit's commands,
which the bus awaits.

**Implicit turns.** A tool that writes, called by the session's GM while no turn is in progress,
opens an implicit turn, so every change carries a turn and the audit stays complete. That holds
for both GMs with one mechanism: an external GM, whose calls may come at any time, and the
internal GM, whose calls during the opening and the wrap-up come with no turn in progress. A
read-only tool (6.1) opens none:

- **Start.** `GmToolRegistries.forSession(session)` serves every tool of the contexts' tool
  classes, with the turn context available, to the internal GM in process
  (`OpenLiveSessionHandler` hands them to its agent session) and to an external GM through the
  MCP server's connection. It runs each call as one turn change
  (`TurnChanges.runToolCall`): with no turn in progress, a call of a tool that writes dispatches
  `OpenImplicitTurnCommand` first, which starts a turn under the active policy version and logs
  `implicit_turn_opened`, `{ tool }`, with visibility `owner_audit`, in it; then it runs the call
  on the live session's value. It records no player input: the GM acted without one. Consecutive
  calls share the implicit turn.
- **Read-only calls.** A read-only tool called with no turn in progress runs in no turn: it
  changes nothing a turn would hold, and in MCP mode most player messages start with a read, which
  would otherwise leave an empty implicit turn each. The rules lookup's `rules_lookup` entry then
  carries no turn (7.5). Inside a turn, begun or implicit, a read-only call runs in it like any
  other. It is still a turn change, so it waits for the changes queued before it: the calls run in
  the order they came, a read sent together with a write runs after it, in the implicit turn the
  write opened, and no turn begins or ends while it runs. The queue holds no model call, only the
  engine's own writes, so the wait costs next to nothing.
- **One call at a time.** Because a call is a turn change, no turn begins or ends while a call
  writes: a turn begun, completed or failed meanwhile waits for the call, and two calls at once
  open one implicit turn. One session's calls therefore run one after another, which a session with
  one GM and one database connection loses little by.
- **End.** Beginning a turn, and beginning, recording or failing a step, completes the implicit
  turn with neither input nor response (audit's `CompleteTurnCommand` with no event ids) and
  discards its pending influences, as for any turn that ends without a response. The GM may also
  fail it; completing it is refused.
- **Audit.** `/explain-turn` of an implicit turn shows `playerInputEventId` and
  `gmResponseEventId` as null, and its audit lists `implicit_turn_opened` with the tool and the
  turn's hidden events. `/audit` lists every `implicit_turn_opened`, so the owner sees where the GM
  ran mechanics outside a begun turn, and each entry's turn id, which `/explain-turn` takes. Over
  MCP the owner's tools `get_owner_audit` and `explain_turn` answer the same (6.5).
- **Opened before the call.** It opens before the call runs, not at the call's first append: an
  append runs inside the handler's transaction, which a refused request rolls back, so a turn
  started there could vanish while the session still named it. A call of a tool that writes opens
  one even when it then appends nothing.
- **What the wrapper must not wrap.** Only the tools of the contexts' tool classes run through
  `GmToolRegistries`. Tools that dispatch play's turn, opening or wrap-up commands, and
  tools that list, open or choose sessions, must not: their commands queue turn changes of the
  same session, which would wait forever, without an error, for the call that queued them, and
  beginning a turn there would open an implicit turn only to end it at once. The wrapper serves
  everything `ToolRegistries` lists, which holds only the contexts' tool classes
  (`TOOL_PROVIDERS`). Play's own tools are another kind of tool (`HOST_TOOLS`, 6.1 and 6.5), with
  a registry of their own, and take the client connection, not a session: a registry of the
  contexts' tools refuses a host tool class, so none can reach the wrapper.
- **After the session ends.** Audit starts no turn in a closed session, so every call of a GM's
  tool is refused once its session ended, read-only ones too: nothing plays in a session after it
  ends. A read-only call outside a turn opens no turn, so `TurnChanges` reads the
  session's status itself and refuses it with `Session <id> has ended` (`SessionEndedError`, the
  error a wrap-up recorded after the end gets).
- **The internal GM.** Its compositions run the GM outside the queue (above), so its calls never
  wait on the run that made them. During a GM turn each call runs in the turn `PlayTurnHandler`
  began, one after another when the model calls several at once, and opens no implicit turn.
  During the opening and the wrap-up a call of a tool that writes opens an implicit turn, so the
  GM can end a fight or advance time there, and the record or the failure of the step ends that
  turn before it writes its own entries. An influence recorded there is discarded then, so the
  engine's GM contract (`buildGmContract`, above) tells every GM to record one only while it
  answers a player's input.
- **Combat's refusal.** Combat refuses a change that reaches it with no turn in progress,
  because each progression record names its turn, in words that tell the GM what to do
  (`requireTurn` in combat):
  `Combat can only change during a turn, and no turn is in progress. Begin a turn, then make the change again.`
  The GM's tools never meet the refusal; only a caller that bypasses `GmToolRegistries` could.

**What an earlier process left in progress.** What a live session has in progress lives in
memory, so a process that stops mid-turn (the player closes Claude Desktop, the TUI dies, the
client's model never completes the turn) leaves the turn `in_progress` in the database, and a step
it began leaves its `session_opening_started` or `session_wrap_up_started` without a record or a
failure. Opening the session closes them: `OpenLiveSessionCommand`, for the internal GM and for an
external one alike, dispatches play's `CloseAbandonedProgressCommand` after it ensures the session
and before it drains the pending influences.

- **Turns.** Audit's `AbandonTurnsInProgressCommand` abandons every turn of the session still in
  progress, in one transaction: each is marked `failed`, linking the `player_input` it logged if it
  was begun, and logs `turn_abandoned`, `{ sequence, message }`, in itself with visibility
  `owner_audit`.
  `/audit` lists that entry, and `/explain-turn` of the turn lists it in its audit, next to the
  turn's hidden events. A turn that recorded no GM response then discards its pending influences;
  one that recorded it keeps them, and the drain that follows finalizes them, as for a completion
  that fails after its response.
- **Steps.** A begun step lives only in the session's runtime, so nothing of it survives but its
  log entries. For each step whose newest entry in the log is the one that begins it, play logs
  `session_opening_abandoned` or `session_wrap_up_abandoned`, `{ startedEventId, message }`, with
  visibility `owner_audit` and no turn, in one transaction. An abandoned wrap-up, unlike a failed
  one, leaves the session open: the player who opens the session again came back to play it, and
  can wrap it up again.
- **Why failed, not a status of its own.** An abandoned turn is a turn that ended without
  completing, which `failed` already means to every reader; the `turn_abandoned` entry says why.
  A status `abandoned` would rebuild the `turns` table for its check constraint and add nothing
  the owner audit does not show.
- **Only turns of earlier processes.** Only the first open of a session in an application context
  closes anything (`LiveSessionRuntimes.closeAbandonedProgressOnce`); a later open waits for that
  run and closes nothing. Only a live session begins a turn or a step, so when the first one opens,
  whatever the session has in progress was left by another process; and opening the session again
  in the same context, as the TUI does when an opening fails or a second connection of the MCP
  host may, never ends what a live session of that context has in progress. A live session dropped
  mid-turn in a running context leaves its turn for the next process to close. A close that fails
  fails the open, and the next open runs it again; what the failed run committed stays. A turn it
  abandoned is not abandoned again, so if discarding that turn's influences failed, they stay
  pending, which does no harm: the drain finalizes only the influences of a turn with a GM
  response, and nothing else reads them.
- **Two processes on one session.** The engine cannot tell a live session of another process from
  one whose process stopped. A second process that opens a session the first one is playing (the
  TUI and the MCP host on one data directory) abandons the first one's turn in progress and closes
  its begun step. From then on the event log refuses every event the first one writes into that
  turn (below): its next tool call in the turn fails with nothing of it stored, and so does its
  completion of the turn, which logs no GM response; its next turn works. A second process that
  ends the session (its wrap-up, `end_session_without_wrap_up` or `/campaign end-session`) leaves
  the first one's turn in progress, and the event log refuses the first one's writes into it the
  same way. The first one's record or failure of the begun step still succeeds, because a step is
  checked in memory only, so the log reads `*_started`, `*_abandoned`, then `*_completed` or
  `*_failed`. Playing one session from two processes at once is not supported.
- **What the event log refuses.** `EventLogRepository.append` takes an event with a turn only
  while the turn is `in_progress` and its session `open`; otherwise it throws audit's
  `TurnEndedError`, whose message says that the turn or the session has ended and what the GM does
  next, and the handler's transaction rolls back with it, so nothing the handler wrote stays (the
  rule is `assertTurnTakesWrites` in audit's domain). The check and the insert run in one
  transaction, a savepoint inside a handler's and `BEGIN IMMEDIATE` on its own, so another process
  cannot end the turn or the session between them, also for the `player_input`, `gm_response` and
  `implicit_turn_opened` entries play appends outside a handler's transaction. Narrative's pending
  influence stores its turn without an event, so it runs the same check (`checkTurn` on the port)
  in its transaction. The writes that close what an earlier process left say so with
  `settlesFailedTurn` in the append's options: the abandon's `turn_abandoned` and the drain's
  `narrative_influence_recorded` land in a failed turn, and in a session that has ended, but never
  in a completed turn. A live session whose write was refused still holds its stale turn: a begun
  turn clears it at its completion or failure, and an implicit turn at the next begin, which fails
  once (SW-140 tracks a guard for the two-process case).

### 7.7 Commands, queries and the domain model

**The buses.** `PlayModule.forRoot` imports `CqrsModule.forRoot()` once. `PlayModule` is the root
of every runtime application context: each app's root module imports it, and the live session's
specs and the module example harness create its context directly, so no other runtime module
imports `CqrsModule`. A second `forRoot()` would build a second set of buses. A context module
lists its handlers in `providers` and exports none of them: `CqrsModule` finds every
`@CommandHandler`, `@QueryHandler` and `@EventsHandler` of the application context when it
bootstraps, which is why a context must be initialised (`init()`, which an application context
does itself) before its buses know the handlers. An app whose root module does not import
`PlayModule` (module-check) imports `CqrsModule.forRoot()` itself.

**Layout**, as checks has it, the context without state:

```
libs/checks/src/
  application/
    commands/   resolve-check.command.ts, resolve-check.handler.ts (and save, attack, contest)
                append-resolution.ts       the audit append the four handlers share
                roll-dice.command.ts, roll-dice.handler.ts   a free roll, logged as dice_rolled
    queries/    get-check-profile.query.ts, get-check-profile.handler.ts
    ports/      checks-system-source.port.ts, dice-seeds.port.ts
    check-subjects.ts                      reads the subjects through characters' sheets
  domain/
    events/         check-resolved.event.ts (and save, attack, contest)
    value-objects/  dice-expression.ts, modifier.ts, check-outcome.ts, check-visibility.ts,
                    profile-arguments.ts
    check-resolution.ts, participant-resolution.ts, rolled-total.ts   stateless domain rules
    roll-algorithm.ts, seeded-random.ts   the roll algorithms by version, the dice each rolls
    profile-parameters.ts                 a profile's parameters and the placeholders of its paths
    check-profile-not-found.error.ts, invalid-check-request.error.ts, ...
    check.types.ts                         the request and result data
  infrastructure/   crypto-dice-seeds.ts   the seeds, from node:crypto's randomInt
  presenters/mcp/   checks.tools.ts, dice.tools.ts (both dispatch)
  testing/          checks-fixture.ts      openChecks: the handlers on real buses, fixed seeds
```

A context with state adds its aggregates and entities to `domain/` and its repository ports to
`application/ports/` (7.1).

**Commands and queries.** A command extends `Command<TResult>`, a query `Query<TResult>`, with
readonly constructor fields: first the `SessionContext` (a command that writes to the session's
log) or the `CampaignContext`, then the request, typed as the domain's request type, which the
tool's parsed input already is:

```ts
export class ResolveCheckCommand extends Command<CheckResolutionResult> {
  constructor(
    readonly session: SessionContext,
    readonly request: CheckResolutionRequest
  ) {
    super();
  }
}
```

- A command or query that has no campaign or session yet takes its input alone
  (`CreateCampaignCommand`, `ListCampaignsQuery`, `WriteCampaignDraftCommand`), and one about a
  record stored by id alone takes the id (`GetSessionQuery`). A record of a campaign or session is
  read with its context, which scopes the read (`GetCheckpointQuery(campaign, checkpointId)`, 5.8).
- Data that one call needs is a field of that call (5.2): `GetTurnExplanationQuery` carries the
  campaign's active policy version, which audit cannot read; the export and reload commands carry
  `requestedBy` (`'player'` or `'gm'`).
- A query may be generic when its answer's type follows from a field:
  `GetCheckProfileQuery<K extends CheckProfileKind>` extends `Query<CheckProfileOf<K>>`, and its
  handler's `execute<K>(query: GetCheckProfileQuery<K>)` satisfies
  `IQueryHandler<GetCheckProfileQuery>`.
- A write that logs is a command even when it reads: `lookup_rules` dispatches
  `LookUpRulesCommand`, because the lookup appends `rules_lookup`, while play's GM context searches
  with `SearchRulesQuery`, which logs nothing.

**Command handlers.** `@CommandHandler(X)`, `implements ICommandHandler<X>`, an `async execute`
that destructures the command. A handler that awaits nothing returns `promiseTry(() => …)`
(`@storywarden/shared/util`) instead, because `@typescript-eslint/require-await` rejects an `async`
method without an `await`, and a throw must still reject the bus's promise. It injects the buses,
the ports and the other contexts' services it reads, positionally. In order:

1. Read what the write does not depend on: data that no other call changes, such as the pinned
   module's profiles or definitions, or the draft agent's suggestion. These reads may be awaited:
   its own context's through its queries (`await this.queryBus.execute(new GetCheckProfileQuery(…))`),
   another context's through that context's exported query, service or port.
2. After the last `await`, in one synchronous segment: load what the write depends on (the
   aggregate, and any state a domain rule checks), run the domain rules (an aggregate's method, or a
   stateless domain function such as `resolveCheck(profile, profileArguments, actor, request)`), and write (save the
   aggregate, append the audit entries). Writes that must succeed or fail together run in one
   `this.transactions.run(() => …)` that also holds those loads, as 7.3 shows; a command whose only
   write is one statement runs it without `TransactionRunner`, because the statement is atomic by
   itself. A file cannot roll back, so it is the last write inside the transaction (section 8).
3. Publish the domain events, after the write committed: `aggregate.commit()` on an aggregate
   merged with `EventPublisher.mergeObjectContext`, or
   `this.eventBus.publish(new CheckResolvedEvent(session.sessionId, result))` when the context has
   no aggregate. A write that fails publishes nothing. Several aggregates of one command publish in
   a fixed order (a character's events, then its owned collection's, then its runtime state's).

Why step 2 holds no `await`: in a handler, every `await` lets another tool call run, because the
MCP SDK starts every request of a stdin chunk without waiting for the one before
(`StdioServerTransport` loops over the buffered messages, and each request runs on its own promise
chain). A handler that loads an aggregate, awaits, and then saves it could overwrite a change
another call saved in between. A synchronous segment cannot be interleaved: node:sqlite runs it to
its end, transaction included. Combat pins this with a spec that starts two tool calls on one
encounter before awaiting either.

A handler keeps the order in which its checks refuse a request: an error that wins over a missing
subject must keep winning. A rule that runs before the lookups runs before them in the handler
(`assertNoAutomaticParticipant(request)` comes before a contest's subjects are read). A new rule
runs after the existing ones, so a request that failed before fails with the same text.

**Aggregates or not.** A context with state loads, changes and saves an aggregate (7.3, 7.4). A
context or a record without state or lifecycle has none: checks holds no state (a resolution reads
profiles and sheets and writes only its audit entry), and a checkpoint or a canon entry is written
once and never changes, so an aggregate would only wrap its constructor; their handlers publish
with `EventBus.publish`. Entities inside an aggregate extend `Entity` from
`@storywarden/shared/domain` (the same entity is the same class with the same id); roots extend
`AggregateRoot` (which carries its id the same way) or, for combat, `VersionedAggregateRoot`. An
aggregate that stores its state is built by `restore(row)` from what its repository read, hands its
state back with `toData()` or `toRecord()`, and a new one comes from a static factory
(`Campaign.create`, `Session.start`, `EncounterEntity.instantiate`).

**The aggregates of each context:**

| Context      | Aggregate roots (entities inside)                                                                                                                                          | Stored as                                                                                                            |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `campaigns`  | `Campaign` (`PolicyVersion`: draft, active, superseded; one active; the pin never changes); `Session` (its lifecycle, which ends once, and its `Scene` and `Recap` values) | its state, through the repository write that matches each change                                                     |
| `characters` | `Character` (module sheet, sheet version, derived cache)                                                                                                                   | its state as it stands (`toRecord()`)                                                                                |
| `characters` | `RuntimeSubjectState` (`SubjectResource`, `AppliedEffect`): one per runtime subject, a character or an encounter entity                                                    | one statement per uncommitted event, in order                                                                        |
| `characters` | `OwnedCollection` (`OwnedItem`, and the prepared power refs): one per character                                                                                            | one statement per uncommitted event, in order                                                                        |
| `characters` | `EncounterEntity`                                                                                                                                                          | its state                                                                                                            |
| `combat`     | `CombatSession` (`Encounter`, `Combatant`)                                                                                                                                 | its events, as progression records, with the projected state (7.4)                                                   |
| `narrative`  | `RegisteredNarrativeRef`; `RelationshipState`, `NarrativeConsequence` and `NarrativeThread` on the base `NarrativeState`                                                   | its state: `load` and `save` (`add` for a new relationship, consequence or thread); the port keeps the row reads too |
| `checks`     | none                                                                                                                                                                       | a resolution writes its audit entry only                                                                             |
| `play`       | none: its commands are flows across the contexts                                                                                                                           | nothing of its own                                                                                                   |

Some aggregates and rules worth knowing:

- `RuntimeSubjectState` holds the rules that span one subject (an exclusive slot is unique among
  its active effects; a recovery changes resources and then removes effects), and it reconciles a
  character's resources with its module and sheet (`reconcile(definitions, sheet, trigger)`, over
  `domain/state-reconciliation.ts`). The same reconciliation starts a new encounter entity's
  resources against its module state and derived cache (`initializeResources`), which
  `InstantiateEncounterEntityHandler` logs as `encounter_entity_resources_initialized` in the
  instantiation's turn, with the most restrictive visibility of the resources, apart from the
  public `encounter_entity_instantiated`. It is not part of `Character`: a sheet reload and a spend
  never need each other's invariants. Writing one statement per event keeps the statements and
  their order the old ones (a superseded effect leaves its slot before the new one takes it, which
  the unique index needs).
- `OwnedCollection` prepares only a granted power, and it moves an item or prepares a power only
  where the module's `OwnedCollectionRules` allow it next to the rest of the collection; carrying
  an item is always allowed. A refusal is `InvalidOwnedCollectionChangeError`, whose message names
  the change and the rule (`Cannot prepare spell:aid: ...`). A sheet reload's reconciliation judges
  the collection against the reloaded sheet: it walks the items that are not carried oldest first
  and the prepared powers by kind and id, keeps each one the rules allow next to the ones it kept
  before, and moves the other items back to carried and unprepares the other powers and the ones
  no longer granted, each with its reason. So an item or power the rules refuse on its own always
  goes, and over a limit the first ones in that order stay. The session startup does not reconcile a
  collection: the rules hold every change, and a reload brings in line a collection stored before
  them. `OwnedCollections` runs each change of it inside the caller's transaction (the owned item
  and power commands, a new character's seeding, a sheet reload), so a seeded sheet that breaks the
  rules fails the character's write. `CampaignSheets.reload` compiles the new sheet before it
  writes anything (a sheet the provider cannot read fails the reload), and compiles it again
  inside the transaction, after the reconciliation, from the reconciled collection: the derived
  cache reads the equipped items and prepared powers from the collection alone. The sheet's
  `equipped` and `preparedSpells` seed a new character, and the `srd5e_v1` provider reads them only
  when no collection is passed: the new character's first compile, before the seeding. A sheet
  reload does not apply edits to them: it only moves back to carried, or unprepares, what the
  reloaded sheet's rules refuse. The reload's result carries the reconciliation, which
  `reload_character_yaml`, `reload_first_character` and `/character reload` show.
  `list_power_state` answers for a character whose rules cannot be read from its stored sheet (one
  the session startup kept), with `preparationRulesUnavailable` and the reason.
- A character's write runs, in one transaction, the write itself, its audit entry and the
  reconciliation's `character_state_reconciled` when there is a session (a reload also logs its
  collection's reconciliation, `owned_collection_reconciled`, public and in the turn, when it moved
  or unprepared something), then publishes the
  character's, its collection's and its state's events (`NewCharacters`, `CampaignSheets`,
  `CharacterProjections`, `CollectionChanges`). The creation rules are the domain's
  `CharacterCreation`; a draft is not saved, the campaign's handle keeps it.
- A character's derived state is compiled by `AdvancementDerivedStateService`, whose failure is
  `DerivedStateCompileError`: it names the character and the provider, with the provider's error
  as its cause. Anything the provider's `compile` throws counts, a bug in the provider included;
  a lookup of the wrong shape (`InvalidAdvancementLookupError`, from `withLookupCheck`) is the
  app's wiring and passes through unwrapped. A call that compiles one character on purpose (an
  import, a creation, a sheet reload, an owned item's change) fails with it and writes nothing.
  The session's startup step (`ReconcileCharactersCommand`) compiles again every character whose
  stored state is stale (a provider version bump makes them all stale) and reconciles its runtime
  state, in one transaction. A character whose compile fails keeps its stored derived state and
  its runtime state, which the step does not reconcile against the old cache, and the step logs
  `derived_state_compile_failed` for the owner audit, in no turn: one bad sheet neither stops the
  session from opening nor undoes the other characters' compiles, and a reload of the fixed sheet
  compiles and reconciles it.
- `NarrativeState` guards the lifecycle: once a state reaches a terminal status, its status never
  changes again (promotion still can), and a retired ref is not registered again.
- A campaign has at most one active relationship of a kind between the same endpoints, its
  natural key. `UpsertRelationshipStateCommand` updates the active relationship with that key, or
  adds a new one, with a new id, when there is none. That includes a key whose relationship was
  retired or superseded: the upsert leaves the ended relationship as it was, for the audit and the
  influences that name it, and only the new one reaches the GM's packet, which shows active
  relationships.
  `RelationshipState.update` still refuses an ended relationship. The partial unique index
  `idx_relationship_states_one_active_per_key` holds the rule in the database too, so a write that
  gets past the handler's lookup still cannot add a second active relationship. Because the new
  relationship exists only after the old one ended, `resolve_narrative_state` cannot name it as the
  old one's replacement; the upsert does. With `supersedes` (its `reasonCode`),
  `UpsertRelationshipStateCommand` ends the active relationship with that key in the same
  transaction, through `RelationshipState.supersede`: it resolves the old one as `superseded`,
  with the new one's id as its replacement, and saves it, which takes it out of the active set,
  then adds the new one. The resolution is the one `resolve_narrative_state` records
  (`NarrativeState.resolve`, the `status` column, and `narrative_state_resolved` in the turn),
  logged and published before the new relationship's change, so the event log shows the link, as
  do `/audit` and `/explain-turn` for a relationship that is not public. `supersedes` without an
  active relationship of that key is refused: the GM asked to end one, and a silent create would
  record no link. The new relationship has the old one's kind and endpoints, which pick the
  relationship it supersedes (`supersede` refuses others). It takes the visibility and promotion
  the request gives, within the kind's rules, and the old one's where the request leaves them out,
  as an update keeps them: a call that does not repeat a hidden relationship's visibility does not
  reveal its successor. The old one and its events keep their own.
- `Session.end()` closes an open session once; `EndSessionCommand` on a closed session writes and
  publishes nothing. It answers whether it ended the session, and logs the entry its caller hands
  it, if any, in the transaction that closes the session, and only then. `Session` applies the recap rule (the last twelve lines) through the `Recap`
  value object.
- Play has no aggregate. Its commands are the flows it orchestrates: `OpenLiveSessionCommand`
  (ensure the campaign and the session, close what earlier processes left in progress
  (`CloseAbandonedProgressCommand`, 7.6), drain the pending influences, run the startup step, open
  the internal GM or, for an external GM, none), the GM's operations `BeginGmTurnCommand`,
  `CompleteGmTurnCommand`, `FailGmTurnCommand`, `OpenImplicitTurnCommand`,
  `BeginSessionOpeningCommand`, `RecordSessionOpeningCommand`, `FailSessionOpeningCommand`,
  `BeginSessionWrapUpCommand`, `RecordSessionWrapUpCommand` and `FailSessionWrapUpCommand`, the
  internal GM's compositions `PlayTurnCommand`,
  `NarrateOpeningCommand` and `WrapUpSessionCommand` (7.6), `EndSessionWithoutWrapUpCommand` (the
  end of a campaign's open session that no live session plays, 6.5), and `DraftCampaignCommand`; its
  queries are `ExplainTurnQuery`, `GetRuntimeResourcesQuery`, `GetTurnContextQuery`,
  `GetLifecycleContextQuery` and `GetOpeningKindQuery`. Its `domain/` holds the rules of what a
  live session has in progress (`session-progress.ts`, `active-turn.ts`, `lifecycle-step.ts`,
  `GmTurnError`, `LifecycleStepError`, `SessionEndedError`), which lives in memory, not in an
  aggregate. Where another context has the command or query, the facade dispatches that one;
  resuming a campaign stays the facade's composition of dispatches, because its result is a
  handle. Play publishes no domain events.
- The campaign studio adds `GetCampaignDraftBriefQuery` and `SubmitCampaignDraftCommand`, which
  `DraftCampaignCommand` composes with the draft agent (7.8).

**Value objects** extend `ValueObject` and carry a rule each: `DiceExpression` parses notation and
rolls from a seed, `Modifier` refuses a term that reads no number, `ResourcePool` keeps a spend
within the pool, `ItemLocation` keeps a carried item free of an assignment key. The constructor is
`private`, static factories validate (`DiceExpression.parse`, `Modifier.of`), and getters read the
value. A value that crosses a boundary (a tool's output, an event-log payload, a read model, a row)
stays plain data, built from the value objects in a fixed key order (`modifier.toData()`), because
the payload's JSON and the `tools/list` contract must stay byte-identical. The plain union a value
object wraps keeps a name of its own (`CheckVisibilityLevel` for `CheckVisibility`; `NarrativeRef`
for `TypedRef`), and a value object does not take a name the shared kernel uses (`Visibility` is
the audit visibility).

**Domain events and the audit log** (7.5, made concrete):

- The audit append stays in the handler, through `EventLogRepository`, with `session.turn` as its
  turn, read at the append and not before: a request that fails never reads the turn (5.5).
- A domain event is named `<Noun><PastVerb>Event`, lives in `domain/events/`, and carries ids and
  plain data (`sessionId`, the result), never a `SessionContext`, whose `turn` may be a getter over
  a file that a later reader would read again.
- `EventBus.publish` runs the synchronous part of each handler inline, inside the command's call
  stack. A handler that throws never reaches the caller: `@nestjs/cqrs` catches the error, logs it
  and sends it to `UnhandledExceptionBus`, and the TUI, whose context runs with `logger: false`,
  logs nothing. So an event handler must not hold work whose failure the command has to report.
- Merge the publisher per instance with `EventPublisher.mergeObjectContext`, never with
  `@Publishable()`: that decorator binds the class to the event bus of the first `CqrsModule` that
  bootstraps in the process, and specs and the module example harness create many application
  contexts in one process.

**Errors** are classes in `domain/` named `<What>Error` in `<what>.error.ts`, with
`override readonly name` and the message the GM or the player reads: `CheckProfileNotFoundError`,
`ActiveEncounterNotFoundError`, `SessionNotFoundError`. Several rules of one kind share a class with
a static factory each and a `private` constructor (`InvalidCheckRequestError.automaticContest()`).
Thrown from a handler, the error rejects the bus's promise and reaches the GM with its message.

**Public API.** `index.ts` exports the commands and queries other projects dispatch (play's
facade, play's module example harness, the MCP server) and the events other projects handle;
handlers, value objects and errors stay inside, unless a spec elsewhere needs them through
`testing/index.ts` (narrative exports its aggregates there, which play's specs seed rows with). The
module exports only what other modules inject: the tool classes and the ports.

**Tests.**

- Value objects, aggregates and domain functions: plain specs with the factories, no Nest. An
  aggregate spec is given a history or a restored state, runs a command method, and checks the
  events (combat's `givenHistory` in `testing/combat-session-history.ts`).
- A library's `testing/` builds its handlers on real buses: `openChecks(profiles, find, seeds)`
  calls `Test.createTestingModule` with `CqrsModule.forRoot()`, the command and query handlers, and
  fakes or static adapters for the ports (`createFakeEventLog()`, `StaticChecksSystemSource`,
  `FixedDiceSeeds`, whose rolls draw the seeds a spec names), then
  `await moduleRef.init()`, because `CqrsModule` registers the handlers at bootstrap. It subscribes
  to `EventBus` to collect the published events, and `closeChecks` closes the module after each
  test. The other contexts have the same: `openAudit`, `openRules`, `openCharacters`,
  `openCombat`, `openCampaigns` and `openNarrative`, over an in-memory database.
- A handler spec drives the handler directly, `moduleRef.get(ResolveCheckHandler).execute(command)`,
  and through the bus, `commandBus.execute(command)`; it checks the result, the audit entries with
  their metadata, and the published events, and that a refused command writes, logs and publishes
  nothing.
- A tool spec spies on the handler, `vi.spyOn(moduleRef.get(ResolveCheckHandler), 'execute')`, and
  checks the command the tool dispatched, `toHaveBeenCalledWith(new ResolveCheckCommand(…))`, or
  with `toStrictEqual` where an absent field matters. The bus looks `execute` up at each call, so
  the spy sees it.
- The module spec imports `CqrsModule.forRoot()` next to the module, calls `init()`, and dispatches a
  command on the real adapters. A module spec that compiles a module importing `CharactersModule`
  imports `CqrsModule.forRoot()` too, for characters' handlers.

### 7.8 Generated content: a brief, then a submission

Content a model writes for the engine, such as a campaign draft, is asked for with a query and
taken back with a command, so any model can write it: the studio's own agent on the configured
`AgentRuntime`, or the model of an MCP client, which has no runtime of ours behind it. Both go
through the same checks and the same writes. Campaign drafts work this way
(`libs/play/src/application/studio/`); new generated content, such as character suggestions,
follows the same shape.

- **One zod schema is the contract.** Its JSON Schema is what every model sees; checks that JSON
  Schema cannot express (a blank title) are refinements on the same schema, with a message, which
  `z.toJSONSchema` leaves out and `safeParse` applies. A campaign draft's schema is a constant
  (`campaignDraftSchema`). Content that depends on the campaign, such as a character suggestion
  whose fields come from the pinned module's character schema and whose step must be one of the
  module's creation steps, gets its schema from one function of the campaign that the brief's
  handler and the submission's handler both call. The submission's handler always builds the
  schema itself from its own campaign and never takes one from the client.
- **The brief is a query** (`GetCampaignDraftBriefQuery`): the instructions, built from the
  request and the campaign (its play mode), and the JSON Schema of the content
  (`z.toJSONSchema(schema, { target: 'draft-07' })`, the dialect the MCP server lists its tool
  schemas in). It refuses a blank request (a blank theme), writes nothing and calls no model.
- **The submission is a command** (`SubmitCampaignDraftCommand`) that takes the content as
  `unknown`, because it comes from a model. Its handler refuses a session that ended
  (`SessionEndedError`) and a blank request as the brief does, checks the content against the
  schema, derives what the engine needs (the slug), writes
  it and appends the audit entry. A submission that fails the check writes nothing and fails with
  one error, `NoCampaignDraftError`, whose message the owner reads; the zod error is its `cause`.
- **The internal path composes the two** (`DraftCampaignHandler`): the brief, then
  `AgentRuntime.generate` with the brief's instructions as its input and the same zod schema as
  its output, then the submission. `generate` rejects with `StructuredOutputError` when the model
  replied without a usable output (not JSON, not the content, a refusal); any other rejection is
  the runtime's own failure. The composing command decides what a generation without usable
  output means: for a campaign draft it is the same `NoCampaignDraftError`, and the runtime's own
  failures pass through; for a character suggestion it is a fallback to an unsuggested draft and a
  note to the player.
- **Clients expose the query and the command**, never their own checks: the TUI through the
  facade's `draftCampaign`, which dispatches `DraftCampaignCommand`, and an MCP client's model
  through play's host tools `get_campaign_draft_brief` and `submit_campaign_draft` (6.5). The
  submission takes the theme back and the draft as any object, so the handler's check answers a
  wrong draft, and a client's model needs the reason its submission failed to correct it: the tool
  fails with the cause's issues (`formatParseError(error.cause)`, as the tool registry formats a
  parse error), while the owner keeps the one message.

---

## 8. Transactions and persistence

Decision, from the spike: **an own synchronous `TransactionRunner` port. No
`@nestjs-cls/transactional`.**

Why: the driver, node:sqlite, is synchronous, so a transaction runs synchronously and a nested one
becomes a savepoint (the spike checked this on better-sqlite3, the driver before node:sqlite).
`@nestjs-cls/transactional` assumes asynchronous work: with the synchronous driver, a
`@Transactional()` method returns a promise while its type stays synchronous,
`TransactionHost.withTransaction` takes an async callback (the case that breaks: writes after the
first `await` land outside the transaction), and three of its propagation modes crash on a
synchronous result. During a synchronous transaction no other JavaScript runs, so no async-local
context is needed to find the open transaction: every statement on the one connection runs inside
it.

```ts
// libs/core/src/database/transaction-runner.ts
/** Work that returns its result synchronously; a function that returns a promise does not fit. */
export type SyncWork<T> = () => T extends PromiseLike<unknown> ? never : T;

/**
 * Runs work in one transaction on the game database and returns its result; a nested run becomes
 * a savepoint, and a failure rolls back only the innermost level. The work must be synchronous:
 * the transaction commits when the work returns, so writes after an `await` would land outside it.
 * A run that is not nested takes the write lock when it begins, so work that reads before it writes
 * waits for another process's write instead of failing.
 */
export abstract class TransactionRunner {
  abstract run<T>(work: SyncWork<T>): T;
}
```

- `DatabaseModule` provides it as `DrizzleTransactionRunner`, which `extends` the port like every
  adapter (4.2) and runs the work through `runInTransaction` on the Drizzle client's connection.
  node:sqlite has no transaction helper, so `runInTransaction`
  (`libs/core/src/database/database.ts`) writes the statements itself: `BEGIN IMMEDIATE` (or
  `BEGIN DEFERRED` when asked), `COMMIT`, and `ROLLBACK` when the work or the commit fails;
  inside an open transaction (`isTransaction`) a `SAVEPOINT`, `RELEASE`, and `ROLLBACK TO` with
  `RELEASE` on failure. Its `work` is a `SyncWork`, like the runner's; it rolls back and throws when
  work forced through a cast returns a thenable (a promise, or a Drizzle query without `.run()`,
  `.all()` or `.get()`), and undoes nothing when SQLite already ended the transaction itself.
- Every transaction that `runInTransaction` begins is `IMMEDIATE` unless the caller asks for
  `'deferred'`: the runner's, and a repository's own when it runs outside a command (audit's turn
  commands, for one). The TUI and the MCP server can write one file, and a transaction reads
  before it writes: a deferred transaction whose read came before the other process's commit
  fails at its first write with "database is locked" at once, because SQLite does not wait the
  busy timeout for an outdated snapshot. An immediate one waits up to the 5 s busy timeout for the
  write lock when it begins (`database.concurrency.spec.ts`). A nested call stays a savepoint.
  Only the migration runner's plan, which only reads and must not wait for a writer, asks for
  `'deferred'` (8.3).
- A handler or service that writes through several repositories injects `TransactionRunner` and
  calls `this.transactions.run(() => …)`. A repository that runs several statements for one call
  wraps them in `runInTransaction(this.db, () => …)` from `@storywarden/core/database`, on its
  Drizzle client; nested in a handler's transaction, it becomes a savepoint. Not Drizzle's
  `db.transaction`, whose statements must go through the `tx` handle it passes, and no `tx` handle
  passed around: on the one connection every statement runs inside the open transaction. Never
  write `BEGIN` or `SAVEPOINT` by hand.
- The contract: synchronous, nested calls become savepoints, a failure rolls back only the
  innermost level. An async callback does not compile.
- No `@Transactional` decorator: it would need the database on `this`, it wraps whole methods while
  handlers wrap part of one, and it would hide the transaction from the method body.
- Specs pass `transactionRunnerOn(db)` for a connection they opened, or a
  `PassThroughTransactionRunner` when the writes go to fakes (`@storywarden/core/testing`).

The connection: `DatabaseModule` opens one per application context with `createDatabase`, a
`DatabaseSync` of Node's built-in `node:sqlite`, so no app carries a native module. It runs in WAL
journal mode, because the MCP server process writes to the same file as the app, with a busy
timeout of 5 s (node:sqlite waits for none by default) and foreign keys on, and is migrated before
any provider reads it (8.3). While a connection is open, the write-ahead log and its index,
`storywarden.sqlite-wal` and `storywarden.sqlite-shm`, sit next to the database file; they go
away when the last connection closes. Raw statements on the connection read integers as numbers
and return each row as an object without a prototype; node:sqlite throws a failed statement's
error with the code `ERR_SQLITE_ERROR` and SQLite's result code, as a number, in `errcode`
(`SQLITE_CONSTRAINT_FOREIGNKEY` is 787), and refuses to bind `undefined` in Node 24, so a raw
statement binds `null` for a missing value.

Multi-row writes: the handlers of characters, combat, narrative and campaigns run the database
writes of a command in one transaction (7.7, step 2), themselves or through the collaborator that
holds it (`CombatChanges`, `CollectionChanges`, `NarrativeInfluenceService`). Checks and rules make
one write per command (an audit entry, or the indexing of a pack, which the rules repository runs
in one transaction), and each of audit's turn commands is one repository call that runs its own
transaction, except `AbandonTurnsInProgressCommand`, which fails each turn and logs its
`turn_abandoned` in one. Play's flows are not one transaction: each command they dispatch is (7.6).

The campaigns commands, one transaction each:

| Command                                | Writes that succeed or fail together                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| create a campaign                      | the campaign row with its policy seed, then its first policy file                        |
| ensure a campaign                      | the campaign row with its policy seed, then the default policy file of a new campaign    |
| draft a policy version                 | the version's lifecycle row and its `policy_change` entry, then its policy file          |
| activate a policy version              | the lifecycle rows, the campaign row and the `policy_change` entry                       |
| start a session                        | the session row, then the recap and the scene it carries over from the session before it |
| ensure a session                       | the session row of a new session, then its default scene                                 |
| update a scene                         | the scene and its `scene_updated` entry                                                  |
| save a checkpoint                      | the checkpoint and its `checkpoint_saved` entry                                          |
| end a session                          | its read, then, if it was open, the closed row and its caller's entry                    |
| update a recap, write a campaign draft | one statement each (the recap, the canon entry), no transaction                          |

Ending a session reads it inside its transaction, so a session that another connection closed
meanwhile ends nothing and logs no entry; `SessionEndedEvent` is published after the commit.

A repository call that opens its own transaction (the campaign insert with its seed, a policy
version upsert or activation) nests in the command's as a savepoint. A policy
file cannot roll back, so it is the command's last write inside the transaction: a file that
cannot be written rolls the rows back, and no campaign or version is left without its file, which
the invariant "missing pinned policy files for existing campaigns are an error" relies on. Only a
commit that fails after the file can leave a file without its row. A leftover draft file stays
visible to `/policy diff`, which reads policy files by number without checking their rows, until
the next draft of that number writes over it. A leftover default file is kept, not overwritten,
when the campaign is ensured again; it holds the same defaults a retry with the same input writes.
Writing a campaign draft writes its file before the canon insert, outside any transaction, and
removes the file when the insert fails. `campaign-commands.transactions.spec.ts` pins each
command's statements and transaction, `campaigns-and-policy.transactions.spec.ts` those of the
campaign and policy repositories, and each handler's spec shows that a write that fails leaves
none of the command's other writes behind.

### 8.1 Where the Drizzle schema lives

Decision: **one schema in `libs/core/src/database/schema/`, one file per context's tables**
(`audit.schema.ts`, `campaigns.schema.ts`, `characters.schema.ts`, `combat.schema.ts`,
`narrative.schema.ts`, `rules.schema.ts`), exported by name from `@storywarden/core/database`.
Each context's Drizzle adapters import the tables they use from there.

Why: foreign keys cross contexts (a character row references its campaign), and a Drizzle table
that references another must import it. Per-context schema files in each library would make
`characters` import `campaigns`, a cycle. The database also has one migration history, which
`core` owns (`libs/core/src/database/migrations/`). A context writes only its own tables; reading
another context's tables in a join or a reference check is allowed.

The schema's conventions: explicit column names; the two `DEFERRABLE` foreign keys (combat's
`encounter_states` and `combatant_slot_states`) declared without the clause, which Drizzle cannot
express; CHECK constraints named `<table>_<column>_check`; no `enum` on text columns and no JSON
mode (8.2); no FTS5 table. `schema/schema.spec.ts` builds a database from the DDL drizzle-kit
generates for the schema and compares it with one the migrations build, table by table through
`PRAGMA table_xinfo`, `foreign_key_list`, `index_list` and `index_xinfo` plus the CHECK texts:
equal except the two `DEFERRABLE` clauses and the FTS5 tables, which it names. It also asserts that
the newest migration snapshot matches the schema.

### 8.2 Repositories on Drizzle

Every repository adapter is on Drizzle, and keeps the SQL semantics its port promises: results,
ordering, error texts and transaction boundaries are part of the contract its specs pin.

**File layout.**

- The tables are in `libs/core/src/database/schema/<context>.schema.ts`, exported by name from
  `@storywarden/core/database` (`eventLog`, `turns`, `campaigns`, …). An adapter imports the tables
  it reads, another context's included (a reference check, a join); it writes only its own.
- The adapter is `Drizzle<Name>Repository` in `infrastructure/persistence/drizzle-<name>.repository.ts`,
  its collaborators in `drizzle-<name>-repository/`. It injects `DrizzleDatabase`, keeps
  `database.db` as `private readonly db: DrizzleDb`, and hands it to its collaborators. The module
  binds the port to it, `testing/index.ts` exports it, and specs build it with
  `new DrizzleXRepository(drizzleDatabaseOn(db))` (`@storywarden/core/testing`).
- Split a repository only when it would pass the 400-line limit, by responsibility, two levels at
  most: the main class builds its collaborators and may hand one to another
  (`DrizzleRulesRepository` hands its `CompendiumLookup` to `RelatedRecords` and
  `PlayBundleBuilder`), and a collaborator owns its queries and builds no collaborators of its own.
  `DrizzleCombatStateRepository` keeps one flat API whose one-line methods delegate to one table
  class per table.

**Repositories and aggregates.** A port of a context with aggregates loads and saves them: `load`
(and a lookup by natural key where the context has one) builds the aggregate with `restore`, and
`save` writes what changed, either its state (`Character`, the campaigns and narrative aggregates)
or one statement per uncommitted event, in order, through the tables' adapters
(`RuntimeSubjectState`, `OwnedCollection`), so the statements and their order are the ones the
rules need. The row reads the queries use stay on the same port.

**Writing queries.**

- Build each query where it runs, on the root client:
  `this.db.select({ … }).from(turns).where(eq(turns.id, id))`. Values are typed against the
  columns. Do not cache prepared statements in the constructor: compiling a query costs
  microseconds, and a query built where it runs reads like the SQL it stands for.
- Run every query through core's helpers: `selectRows(query, shape)`, `selectRow(query, shape)`
  (`undefined` when no row matches), `selectExists(query)` and `runStatement(statement)`. Never
  call `.all()`, `.get()` or `.run()` yourself. Drizzle wraps a failed statement's error in a
  `DrizzleQueryError` whose message is the SQL; the helpers rethrow the driver's error, so callers
  read `FOREIGN KEY constraint failed` or `database is locked`, and checks of `error.code` (rules'
  FTS syntax errors) work.
- Select explicit fields (`{ eventId: eventLog.id, … }`), and pass a zod row schema with its label
  as `shape`: every row is checked, so a corrupt row fails with
  `Unexpected <label> row read from the database: …`, and so does a column the database does not
  constrain (`event_log.visibility`). Drizzle decodes an INTEGER column with `Number`, so text stored
  in one reads as `NaN`, which the row check reports.
- An insert names its columns. Drizzle writes every column: `NULL` for an omitted nullable one, and
  the schema's default for an omitted one with a default, which the schema spec pins to the
  database's. Take an inserted id from `lastInsertRowid`. Use `.returning({ … })` only where the
  statement needs a value the database computes (combat's progression insert reads `created_at`),
  and read it through `selectRow` or `selectRows`.
- An update leaves a key whose value is `undefined` out of `SET`. Where a column must be cleared,
  pass `null` (`?? null`).
- Conflict clauses keep exact semantics:
  - `ON CONFLICT (a, b) DO UPDATE SET c = excluded.c` is
    ``.onConflictDoUpdate({ target: [t.a, t.b], set: { c: sql`excluded.c` } })``, with every
    `excluded.` reference and every other `SET` term (`` updatedAt: sql`CURRENT_TIMESTAMP` ``).
  - `ON CONFLICT (…) DO NOTHING` is `onConflictDoNothing({ target: [...] })`, which skips only a
    conflict on that key.
  - `INSERT OR REPLACE` and `INSERT OR IGNORE` stay whole raw statements,
    ``runStatement({ run: () => this.db.run(sql`INSERT OR REPLACE …`) })``. `OR REPLACE` deletes the
    conflicting row first, so its `ON DELETE CASCADE` children go too (a replaced
    `compendium_records` row takes its `compendium_facets` with it), which `onConflictDoUpdate` does
    not do, and the insert builder has no `orReplace`. `OR IGNORE` also skips rows that break
    `NOT NULL` or `CHECK`, while `onConflictDoNothing()` skips only uniqueness conflicts. A raw
    insert binds every value with `sql.param`: a bare `${undefined}` in a `sql` template renders
    nothing.
- An update sets an expression with `sql`: `` completedAt: sql`CURRENT_TIMESTAMP` ``, or
  `` gmResponseEventId: sql`COALESCE(${turns.gmResponseEventId}, ${eventId})` ``.
- A condition that several queries share is one function (`inSessionScopes(db, columns, sessionId)`
  in combat: a scope belongs to a session when it is the session, one of its encounters, a
  combatant of those encounters or a character of its campaign).

**When to use raw `sql`.**

- Inside the query builder, for what it has no operator for: `COALESCE(MAX(…), 0) + 1`,
  `CURRENT_TIMESTAMP`, a constant in an existence check (``select({ found: sql`1` })``),
  `COLLATE NOCASE`, a `json_each` join, and FTS5's `MATCH` and `rank`.
- A raw `sql` field of a select comes back as a `bigint`: Drizzle's node:sqlite driver reads a
  mapped select's integers as `bigint` (`setReadBigInts`), and only columns decode them. Map it:
  ``sql`COALESCE(MAX(${turns.sequence}), 0) + 1`.mapWith(Number)``.
- The FTS5 tables have no Drizzle table. Select from them with ``.from(sql`rules_sections_fts`)``
  and raw fields, with the pack as a bound condition, so every search stays pack-scoped. A whole
  statement in raw SQL, such as an FTS5 insert or delete, runs as
  ``runStatement({ run: () => this.db.run(sql`…`) })``, so it goes through the helper too.

**JSON columns.** They are `text()` columns, never `text({ mode: 'json' })`, which parses without a
schema and fails with a bare `SyntaxError`. Write `JSON.stringify(value)`; read the text and parse
it with `parseJsonColumn(schema, text, { column, owner })`, or the library's own parser where it has
one (`turn_explanations.state_ids_json`), so a corrupt value fails with
`Invalid <column> stored for <owner>`. A text column with a fixed set of values is a plain `text()`
too; zod narrows it as the row is read.

**Result order.** Write every `ORDER BY` term, tie-breakers included, in order:
`.orderBy(desc(turnExplanations.createdAt), desc(turnExplanations.eventLogId))`, `asc()` or the bare
column for `ASC`, and `.limit(n)`. An expression orders with `sql`
(``desc(sql`(${sessions.status} = 'open')`)``, ``desc(sql`rowid`)``). The repository specs, the
golden session and the MCP stdio snapshot pin the order.

### 8.3 Migrations

The migrations are in drizzle-kit's folder format in `libs/core/src/database/migrations/`: one
folder per migration, `<timestamp>_<name>/`, with its `migration.sql` (a
`--> statement-breakpoint` comment after each statement) and the `snapshot.json` drizzle-kit
wrote for the schema. The first, `20261128124509_baseline`, is the schema the database had before
Drizzle, verbatim. Prettier skips the snapshots, and `.gitattributes` marks them generated.

`runMigrations(db, folder?)` (`migration-runner.ts`) applies them, not Drizzle's `migrate()`:
SQLite ignores `PRAGMA foreign_keys = OFF` inside a transaction, and a table rebuild needs it off.
The runner plans without writing, so an up-to-date database takes no write lock; then it plans
again inside one immediate transaction, with foreign keys off around it and
`PRAGMA foreign_key_check` before the commit. All pending migrations run in that one transaction,
all or none. History goes to `__drizzle_migrations` in Drizzle's columns. A history that names a
migration this version lacks fails with an error that says a newer version of the app migrated the
database and names the unknown migrations. The builds copy each `migration.sql` to
`dist/migrations/<migration>/` next to the app's bundle (section 10), so the runner reads a folder
in the bundle and in specs run from source alike.

A database the runner before Drizzle migrated has a `schema_migrations` history. A history of
exactly the baseline is adopted: the baseline is recorded in `__drizzle_migrations` and
`schema_migrations` dropped, with no data touched; an empty one gets the baseline run; any other is
refused. The takeover is one way: a build from before Drizzle cannot open an adopted database; it
fails with `table campaigns already exists` and changes no data. `migrateTheLegacyWay`
(`@storywarden/core/testing`) builds such a database for specs, and
`apps/mcp-server-e2e/src/legacy-database.spec.ts` has the MCP server adopt one and play on it.

The baseline is itself a squash: before the first public release, the history of the runner before
Drizzle was squashed into that one migration. A database created before the squash names other
migrations in `schema_migrations` and cannot be upgraded: the runner refuses it with an error that
names the file, says an older development version created it, and tells the player to delete it.
Deleting that file, or the whole data directory to drop the campaign files that belonged to it too,
starts a new database on the next run (`docs/configuration.md`, "The Data Directory").

A schema change: change the schema file, then run `npx drizzle-kit generate --name <change>` from
the workspace root (`drizzle.config.ts`), which writes the next folder. Review its SQL before it
lands. A rebuild of `encounter_states` or `combatant_slot_states` (`__new_<table>`) drops
`DEFERRABLE`, and FTS5 tables are not in the schema, so those migrations are written by hand
(`--custom`). A migration that moves data gets its data steps written into the generated file, as
`scope_checkpoints_to_their_campaign` backfills each checkpoint's campaign and session from the
event log. The schema spec fails until the newest snapshot matches the schema, and the migration
runner's spec shows how to test a migration on a copy of the folder. `migrations.spec.ts` runs each
migration after the baseline alone, on a database the migrations before it built with rows in it,
and checks the rows it keeps; a later migration changes neither side. Specs that check a migrated
database's history compare it with `migrationNames()`, so a new migration needs none of them
changed.

---

## 9. Tests

### 9.1 Specs sit next to their subject

Every test is a `*.spec.ts` (`*.spec.tsx` for ink components) next to the code it tests. There is
no top-level `tests/` folder.

- A spec's subject is the file it mainly exercises: `combat-changes.spec.ts` next to
  `combat-changes.ts`. A subject with several specs gets `<subject>.<aspect>.spec.ts` (3.1).
- Integration specs that drive several classes of one library sit next to the class at the top of
  the flow: `libs/play/src/application/live-session/lifecycle-and-turns.spec.ts`. A few integration
  specs of a library's persistence have no single subject and are named after what they cover
  (`campaigns-and-policy.spec.ts`, `migrations-and-schema.spec.ts`,
  `campaigns-and-policy.transactions.spec.ts` in campaigns, `turns-and-events.spec.ts` in
  narrative), and so is campaigns' `campaign-commands.transactions.spec.ts`, which pins the
  transaction of every campaigns command.
- Specs of `characters`, `combat`, `checks`, `narrative` or `rules` that need a loaded system
  module live in `libs/game-systems/src/bundled-systems/`; specs in `play` load modules in place
  (2.2).
- Specs never build paths from `process.cwd()`: Nx runs each project's tests in that project's
  folder. They take the systems root from `@storywarden/game-systems/testing` and other files
  relative to `import.meta.url`.
- Specs never read `process.env`: Nx loads the root `.env` into every task, and a developer's
  `.env` must not change a spec. Code reads its configuration from the env object it is given
  (4.1).
- Each project has its own `vitest.config.mts`, which calls `defineProjectTests` from
  `tools/build/vitest-project.ts`, and the `test` target `@nx/vitest` infers (`e2e` in the e2e
  project). Vitest 5 on Vite 8 compiles specs with the same Oxc transform and decorator options as
  the app bundles, runs files in parallel on two workers, and sets `FORCE_COLOR = '0'` (Nx forces
  colours, which breaks the TUI specs that compare plain text). A Nest context costs about 1.4 ms,
  so specs may create one per test. `tools/build/` is no project of its own: the root project's
  `test` target runs its specs with `tools/build/vitest.config.mts`.

### 9.2 Test support

- **Per library:** `src/testing/` holds the library's fakes, seeds and fixtures. Its `index.ts` is
  the `@storywarden/<lib>/testing` entry point and exports what other projects' specs use: the
  `Drizzle*` adapters, which no production code outside the library constructs, the static system
  sources (`StaticCombatSystemSource`, `StaticChecksSystemSource`, …), the
  `<Context>PortsModule.forSpec(...)` modules (5.4), the context values specs use
  (`charactersCampaign`, `checksSession`, …), and the fixtures that open a library's handlers on
  real buses (`openAudit`, `openRules`, `openCharacters`, `openCombat`, `openChecks`,
  `openCampaigns`, `openNarrative`; 7.7).
- **Core:** `@storywarden/core/testing` has the scripted `AgentRuntime`
  (`createScriptedAgentRuntime`), `drizzleDatabaseOn(db)` and the transaction runners for a
  connection a spec opened, `openTracedDatabase` (a migrated in-memory database that records every
  statement it runs, transaction statements included), `migrateTheLegacyWay`, `migrationNames`
  (every migration of this version, the history of a database brought up to date), and
  `seedCampaign`, `seedSession` and `seedEncounter`, which write campaign, session and encounter
  rows for specs in libraries that may not import campaigns or combat (1.4). Characters'
  `testing/` adds `seedEncounterEntity`, an entity of a session, and `SeededSessionEncounters`, the
  `SessionEncounters` adapter `CharactersPortsModule.forSpec` binds, which reads the encounter
  rows.
- **Shared helpers:** `@storywarden/shared/testing` (`defined`, the typed `expect`, `notStubbed`,
  and `runThroughLink`, which runs a built app through a symbolic link to it).
- **Play:** `testing/play-application.ts` (`createPlayApplication`) creates an application context
  of `PlayModule` for specs; `createLiveSession` (a live session on a context of its own, closed by
  its `close()`), `openStorywarden` (the facade on a context of its own, closed by `dispose()`),
  `openLiveSessionContext` (a live session opened through its command, for the specs of play's
  handlers), `openPlayStorage` (the context libraries' providers on a connection of their own, to
  seed rows and read what the code under test wrote) and `inMemoryPlayContexts` (each module
  example's context, which its spec hands to the example harness, with `DiceSeeds` overridden by
  the seeds the example names).
- **Fixtures** (YAML, Markdown, JSON) sit in `src/testing/fixtures/` of the library that owns the
  concept: the campaign policy fixtures in `libs/campaigns/src/testing/fixtures/`.
- **Apps:** an app has no entry points, so its helpers sit in `apps/<app>/src/testing/` and only
  its own specs use them.
- **Fakes.** An `@Injectable()` class types each dependency as its class or port, so its spec
  cannot pass an object literal (`no-unsafe-class-instance-assignment`). The spec builds the real
  collaborators on an in-memory database, a small subclass of a port where it needs a fake one (a
  port is abstract, and its fake is one more adapter, such as `createFakeEventLog()` from
  `@storywarden/audit/testing`), and replaces one method of a real instance with `vi.spyOn` where
  it checks a call, stubbing every other method a call could reach with `notStubbed(path)`. No
  `as` casts to make a fake fit.
- **Module specs.** Every library's `<context>.module.spec.ts` compiles its module (5.7, step 8);
  `play.module.spec.ts` proves play's exports and the context port bindings; each app's root
  module has a spec that creates its application context.
- Production code never imports `testing/` (1.6).

### 9.3 End-to-end specs

The tests that drive a whole process live in **`apps/mcp-server-e2e`**
(`implicitDependencies: ["@storywarden/mcp-server"]`, target `e2e`):

| Spec                                   | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/host-mode.spec.ts`                | the server started with no argument in an empty home folder: create a campaign, import a character, open a session and run a mechanic, whose events carry an implicit turn                                                                                                                                                                                                                                                                                                |
| `src/golden-session.spec.ts`           | a whole session from scripted MCP clients on the built server: a chat creates a campaign, opens the session, narrates the opening and plays two turns (a hidden check, a fight); the TUI's GM advances the fight's round in its briefing, in an implicit turn, then the TUI plays a turn and explains the client's turn with its hidden check; a second chat resumes from the stored story, plays a turn and wraps up. Every event of a tool that writes carries its turn |
| `src/mcp-stdio.spec.ts`                | the MCP stdio protocol and `tools/list` against `src/__snapshots__/tools-list.json`                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/shutdown.spec.ts`                 | that the process closes its database (no `-wal` file left) on stdin close, SIGTERM, SIGHUP and SIGINT, and when a host ends it at once on SIGTERM, as Claude Desktop does                                                                                                                                                                                                                                                                                                 |
| `src/default-paths.spec.ts`            | that the process, without path arguments, opens the database in the data directory and loads the bundled modules                                                                                                                                                                                                                                                                                                                                                          |
| `src/legacy-database.spec.ts`          | the server adopting a database the runner before Drizzle migrated, whose rows stay, and playing the campaign's next session on it                                                                                                                                                                                                                                                                                                                                         |
| `src/claude-desktop-extension.spec.ts` | the packed Claude Desktop extension: its manifest and files, and its server started as Claude Desktop starts it, which writes nothing into the extension's folder (section 10)                                                                                                                                                                                                                                                                                            |
| `src/bundle-contents.spec.ts`          | that the built bundle includes no module of core's `/ai-providers` and neither includes nor imports an AI provider SDK (from its source maps and chunks), since the server runs no GM (4.1)                                                                                                                                                                                                                                                                               |
| `src/support/mcp-stdio.ts`             | the helpers                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

They launch the built MCP server process directly, most with both paths named
(`stdioServerLaunch` in `src/support/mcp-stdio.ts`), `host-mode.spec.ts` and
`default-paths.spec.ts` with none, which is what makes them end-to-end; the golden session needs no
TUI process, so there is no `tui-e2e`. Two specs outside it start a built app too: the TUI's and
module-check's `main.bundle.spec.ts` run the app's bundle through a symbolic link, as an installed
command is, and their projects' `test` targets build it first. In `mcp-stdio.spec.ts` a live
session of the spec seeds the campaign and reads the audit, without ever beginning a turn, and the
client opens the same session through the host tools (`openStdioSession`); the server runs its
calls as an external GM's, in an implicit turn of its own (5.6). No spec plays one session from two processes at once, which the
engine does not support (7.6). The `e2e` target depends on `@storywarden/mcp-server:build`, because
the specs launch the built server, and on `@storywarden/mcp-server:pack-extension`, whose `.mcpb`
`claude-desktop-extension.spec.ts` unpacks and starts. `npm test` runs `nx run-many -t test e2e`,
and CI runs the `e2e` target next to `test` (section 10), so these specs run on every pull request.

### 9.4 Regression guards

| Guard                                                       | Where                                                                      |
| ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| golden session                                              | `apps/mcp-server-e2e/src/golden-session.spec.ts`                           |
| MCP stdio and the `tools/list` snapshot                     | `apps/mcp-server-e2e/src/mcp-stdio.spec.ts`; the snapshot byte-identical   |
| tool order (57 with a turn context, 56 without)             | `libs/play/src/application/tool-server/tool-providers.spec.ts`             |
| play's host tools, their order, and the session tools after | `libs/play/src/presenters/mcp/host-tool-registries.spec.ts`                |
| every tool's events carry the GM turn they ran in           | `libs/play/src/application/tool-server/tool-providers.turn-events.spec.ts` |
| a GM's writes run in a turn, a read opens no turn           | `libs/play/src/application/tool-server/gm-tool-registries.spec.ts`         |
| which tools are read-only, and that they change nothing     | `tool-providers.spec.ts` and `tool-providers.turn-events.spec.ts` in play  |
| a database the runner before Drizzle migrated               | `apps/mcp-server-e2e/src/legacy-database.spec.ts`                          |
| the bundled modules and their examples                      | `npm run module:check`, the `check-modules` target                         |

Every pull request runs them, through `npm test` and CI. A change that has to edit a guard's
assertion is wrong unless changing that behaviour is its purpose, and says so.

### 9.5 Architecture specs

`tools/architecture/` pins the workspace rules:

- `module-boundaries.spec.ts`: every project has one `scope:` and one `type:` tag, every tag meets
  a constraint and every constraint names only tags that projects carry, the scopes form no cycle,
  the boundary rule covers every project's sources, a forbidden import fails (the TUI importing
  core, a context other than game-systems importing a plugin), and deep imports and imports of apps
  fail while every exported entry point passes.
- `layers.spec.ts`: the layer rule rejects a sample bad import of each kind, a library's root files
  included, and accepts the allowed ones; the testing rule and the module-example rule hold; no file
  sits at a library's root besides `index.ts`, the module files and their specs; and no folder
  inside a layer carries a layer's name, and no index or module file inside a layer has a folder
  next to it.
- `no-type-import-injection.spec.ts`: the local rule of 4.3.
- `forbidden-terms.spec.ts`: no file outside `docs/history/` names the project's earlier working
  name, the trademark the 5e module avoids or a link into the private issue tracker, in its text
  or its path.

The rule specs take the rules from the configuration ESLint resolves out of `eslint.config.mjs`
(`ESLint.calculateConfigForFile`) and lint probe files with them, so they pin what `npm run lint`
applies and import nothing across project folders. The boundary rule reads the project graph Nx
caches, so the specs build it first (`createProjectGraphAsync`). Nx's own cycle detection, inside
`@nx/enforce-module-boundaries`, reports any cycle between projects.

`forbidden-terms.spec.ts` lists the files with `git ls-files --cached --others --exclude-standard`,
so it reads every file git tracks and every new file that no `.gitignore` excludes: a new file fails
before its first commit. It skips binary files (a NUL byte in the first 8000 bytes, git's own test)
and symbolic links, whose targets it reads under their own paths. It matches the terms in any case,
and the space in a term matches any white space, so prose wrapped between its words is found. It
reports every match as `path:line: text`, or `path: the path` for a file name. The spec holds the
terms, each with the reason it is forbidden, and the one excluded folder, `docs/history/`, whose
records keep the names of their time; it skips itself, because it names the terms. The lockfile and
generated files, such as drizzle-kit's snapshots and the `tools/list` snapshot, get no exception:
they are published with the rest. The project's `test` target takes `{workspaceRoot}/**/*` as an
input, which Nx resolves to the same files, because it ignores what `.gitignore` ignores; so the
cache key covers every file the spec reads, and `nx affected` runs it for a change to any file, a
doc included.

---

## 10. Toolchain

The toolchain comes from the spike ([`2026-11-nestjs-nx-spike.md`](../history/architecture/2026-11-nestjs-nx-spike.md));
each item names the spike's section.

### Versions and format

- **Versions** (all): Node 26 for development and CI (`.nvmrc`), and Node 24.15 or newer for the
  apps (`engines`): Claude Desktop runs the MCP server on the Node 24 of its Electron, and
  node:sqlite is a release candidate from 24.15 on, so CI also runs the end-to-end specs on Node
  24.15.0 (`docs/claude-desktop-extension.md`); npm workspaces; `nx` and every `@nx/*` plugin
  24.1, upgraded together with `nx migrate`; TypeScript `~6.0.3` (typescript-eslint and
  `@nx/js/typescript` need its API); Nest 12.6 and `reflect-metadata` 0.2; rolldown 1.3; Vitest
  5.1 on Vite 8.4; MCP SDK v1; `drizzle-orm` and `drizzle-kit` `1.0.0-rc.6`, pinned exactly. The
  Nx plugins are `@nx/js`, `@nx/rolldown`, `@nx/vitest`, `@nx/eslint` and `@nx/eslint-plugin`; not
  `@nx/nest`, whose generators write a CommonJS webpack app.
- **Module format** (1): ESM everywhere, because ink cannot be loaded from CommonJS.
- **Imports without `.js`** (2): `"module": "preserve"` (bundler resolution) in
  `tsconfig.base.json`.
- **Import paths** (8): the TS solution setup (npm workspaces, project references, `nx sync`,
  `exports` pointing at source; 1.2).
- **Type checking** (2): `tsc` only type-checks; it never emits JavaScript. `tsconfig.base.json`
  sets `composite` and `emitDeclarationOnly`; each project's `tsconfig.json` references its code
  config (`tsconfig.lib.json`, or `tsconfig.app.json` in an app: the code and `testing/`) and its
  `tsconfig.spec.json`, and writes declarations to its git-ignored `out-tsc/`. The e2e project and
  `tools/architecture` have one composite `tsconfig.json`. `nx sync` keeps every `references` list,
  the root solution file's included, in step with the project graph, and CI's `nx sync:check` fails
  on a stale one. The inferred `typecheck` target runs `tsc --build --emitDeclarationOnly` after the
  `typecheck` of the projects it imports, whose declarations it reads. Each `typecheck` first
  deletes the project's `out-tsc/` (`targetDefaults` in `nx.json`), so Nx's cache key, which covers
  the project's files and its dependencies' declarations, decides when a project is checked again:
  `tsc --build`'s own timestamp test misses changes in other projects. The root project's
  `typecheck` runs `tsc --build tsconfig.tools.json` over `tools/build/` and the config files.

### Build and run

- **Build** (1): each app is bundled with rolldown to ESM (`apps/<app>/rolldown.config.ts` over
  `defineAppBundle` in `tools/build/app-bundle.ts`, the `build` target `@nx/rolldown/plugin`
  infers). Oxc emits the decorator metadata from `tsconfig.app.json`, and `keepNames: true` keeps
  class names, which Nest reports and CQRS looks event handlers up by. Every bundle targets the
  floor of `engines` (`transform.target`, `node24.15` today), which `app-bundle.ts` reads from the
  root `package.json` and `targetDefaults` make an input of every `build`, so syntax newer than
  Claude Desktop's Node 24 is lowered. Libraries are not buildable.
  `tui` and `module-check` keep third-party packages external, Nest, rxjs and `drizzle-orm`
  included; `mcp-server` bundles every package it imports, for a fast start and no `node_modules`
  next to it, except the optional packages Nest loads on demand. A bundle that includes npm
  packages gets `THIRD_PARTY_NOTICES.md` next to it (`thirdPartyNotices` in
  `tools/build/third-party-notices.ts`): every package whose code is in a chunk, read from the
  modules rolldown rendered, with its version, the license its `package.json` declares, and the
  license and notice files it ships, or the standard text of its license from
  `tools/build/licenses/` when it ships none; a package with neither fails the build. Rolldown's
  runtime and the decorator helpers it embeds from `@oxc-project/runtime` count as packages too:
  the notices quote their license files as installed, with `@oxc-project/runtime` a dev dependency
  pinned to the version rolldown embeds, which the build checks. The TUI's and module-check's
  notices name only those two, because they keep the packages they import external. The database
  driver is Node's own
  `node:sqlite`, so no bundle needs a native module. The MCP server's entry, `main.ts`, only checks
  that the Node it runs on is 24.15 or newer and has `node:sqlite`, then imports the server
  (`launch.ts`), which the bundle keeps in a chunk next to `main.js`. A Node without `node:sqlite`
  would fail to load the server's code with a bare "No such built-in module", and Node 22.13 to
  23.x, whose `node:sqlite` lacks `setReturnArrays` and `isTransaction`, at the first query; the
  check prints which Node it found and Claude Desktop's "Use built-in Node.js for MCP" setting
  instead. The entry runs only as the program, as the TUI's and module-check's do: each tells it
  with `runsAsProgram` from shared's `/process`, which compares the entry's `import.meta.url` with
  the real path of the file Node was started with. Node gives the program the URL of its real
  path, so a path through a symbolic link, such as the command `npm install -g` makes or a Claude
  Desktop extension in a folder behind one, must resolve first.
  Workspace libraries are always bundled from source, never external.
- **Decorators** (6): `experimentalDecorators` and `emitDecoratorMetadata` in every project; TC39
  and legacy decorators cannot share a TypeScript project. `@Tool` is a legacy method decorator
  with five type-level checks (definitions on the prototype, bound per instance by `toolsOf`; 6.1).
- **Injection by type** (1, 8): inject a class imported as a value; `import type` leaves `Object`
  in the metadata. Guards in 4.3.
- **Paths an app resolves** (1, 5): bundling breaks paths computed from a source file's
  `import.meta.url`, so no library computes one:
  - the **systems root** is configuration that each app resolves from its own location with
    `bundledSystemsRoot(import.meta.url)` from core's `/config` (`apps/<app>/dist/` and
    `apps/<app>/src/` both sit three folders below the workspace root) and passes to
    `PlayModule.forRoot` or `GameSystemsModule.forRoot`; specs take it from
    `@storywarden/game-systems/testing`. The install layout is a contract: an app's bundle sits at
    `<install root>/apps/<app>/dist/main.js` and the system modules at `<install root>/systems/`,
    as in the workspace. A package with another layout names the folder itself: the Claude Desktop
    extension (SW-127), with `server/main.js` and `systems/` at its root, passes
    `--systems-root ${__dirname}/systems` to the MCP server from its manifest;
  - the **migrations folder** is copied next to each bundle (`dist/migrations/`), so
    `new URL('./migrations/', import.meta.url)` in the migration runner holds both in the bundle
    and in specs run from source.
- **Claude Desktop extension**: the MCP server's `pack-extension` target depends on its `build`,
  runs `apps/mcp-server/extension/assemble-extension.ts` (Node runs it with its types stripped;
  `tsconfig.tools.json` type-checks it) and packs the result with `mcpb pack` from
  `@anthropic-ai/mcpb`, pinned exactly, into the git-ignored
  `apps/mcp-server/extension/dist/storywarden.mcpb`: the manifest (MCPB 0.3, the server's version
  and `license`, `engines` as the Node range, `--systems-root ${__dirname}/systems`), the icon, the
  root `LICENSE`, the bundle's JavaScript and migrations under `server/`, `systems/` without each
  module's `examples/`, and `THIRD_PARTY_NOTICES.md`: the system modules that carry a license of
  their own, then the bundle's notices.
  `docs/claude-desktop-extension.md` records the choices.
- **MCP launch** (5): an MCP client runs `node apps/mcp-server/dist/main.js` with no required
  argument (5.6). The TUI does not launch the server, so its build does not build it. From spawn to the first `tools/list` reply takes about 250 ms.
- **MCP server** (5): an own thin wrapper over the MCP SDK on a Nest application context with a
  stderr logger, not `@nestjs/mcp` (section 6).
- **Dev loop** (4): `npm run dev` is
  `nx run @storywarden/tui:build --tui=false && node apps/tui/dist/main.js`. Nx's terminal UI
  takes the keystrokes of a task it runs, so it is off, and `node` runs the bundle as npm's direct
  child. The TUI's `serve` target depends on `build` and runs the bundle, not the sources (`node`
  cannot run this code: decorators and parameter properties).
- **`module:check`** (4): the `module-check` app's `check-modules` target depends on its `build`
  and takes `{workspaceRoot}/systems/**/*` as an input; `npm run module:check` runs
  `nx run @storywarden/module-check:check-modules`. The CLI runs on a plain Nest application
  context and parses its one optional argument, `<system-id>[@<version>]`, with `node:util`
  `parseArgs`, not `nest-commander`: faster to start, no CommonJS dependency and no
  peer-dependency override. It refuses any option, wherever it stands, with its own message.

### Tests, lint and CI

- **Tests** (3): Vitest 5 on Vite 8 through `@nx/vitest`, with Oxc (no plugin; `unplugin-swc` is
  the drop-in fallback); `FORCE_COLOR = '0'`; `maxWorkers` instead of `poolOptions`; mock
  implementations that the code calls with `new` are `function` expressions. Specs read files
  outside their project, so those files are inputs: `targetDefaults` add `systems/**` to `test`
  and `e2e`, the TUI's `test` adds `docs/playing-in-the-terminal.md` (its command catalog spec
  checks the guide's command list against the catalog), and `tools/architecture`'s `test` takes
  every file git does not ignore (`{workspaceRoot}/**/*`), because its specs read the ESLint
  configuration and the manifests and its forbidden-terms spec reads every file (9.5). The `e2e`
  target, whose specs spawn the MCP server, depends on `@storywarden/mcp-server:build` and
  `pack-extension` (9.3). The `test` targets of `tui` and `module-check` depend on their own
  `build`, because each app's `main.bundle.spec.ts` starts its bundle through a symbolic link. The
  root `vitest.config.mts` lists the projects for `npm run test:watch`, which builds the three apps
  and packs the extension first; `@nx/vitest` skips it.
- **ESLint** (8): one flat config with `nx.configs['flat/base']`, `js.configs.recommended`,
  `tseslint.configs.strictTypeChecked` with `projectService`, `no-extraneous-class` with
  `allowWithDecorator`, `@nx/enforce-module-boundaries` with 1.4 (on `{apps,libs,tools}/**/src/**`
  only: a project's config files import their helpers from `tools/build/`), the repo's own rules
  (template expressions, the length caps of 150 lines per function and 400 per file in production
  code, Prettier last), `eslint/layers.mjs` and `local/no-type-import-injection`. Lint runs through
  Nx, which refreshes the project graph that the boundary rule reads. No rule is disabled by a
  comment or per-file config.
- **CI** (9): `.github/workflows/ci.yml` runs `nx affected` on pull requests and `nx run-many` on
  `main`, over `lint typecheck test e2e build check-modules`, one task at a time (`--parallel=1`:
  the 2-vCPU runner's two test workers use both CPUs); checkout with `fetch-depth: 0` and
  `nrwl/nx-set-shas`; `nx sync:check` and Prettier as plain steps. The `verify` job keeps the
  `.mcpb` the `e2e` target packed as the run's artifact (`actions/upload-artifact`, unzipped, kept 7 days). It
  has no cache step: Nx binds its local cache to the machine and refuses a cache restored on
  another runner, so every CI run starts without one.
- **Transactions and Drizzle** (7): section 8.
