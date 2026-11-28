# Target Architecture: NestJS on Nx

This is the agreed design for moving Storywarden to an Nx monorepo of NestJS apps and
bounded-context libraries (Linear project "Storywarden on NestJS and Nx", issues SW-72 to SW-98).
Every later issue in the project builds on it. Where an issue's text and this document disagree,
this document wins; an issue that changes a decision here updates this document in the same PR.

`CLAUDE.md` and the other files in `docs/architecture/` describe the code as it is. This document
describes where it goes. The file map, [`nest-nx-file-map.csv`](nest-nx-file-map.csv), gave every
file under `src/` and `tests/` its new path; the phase 1 move (SW-75) followed it.

The toolchain (compiler, bundler, module format, test transform, MCP launch, transactions) comes
from the toolchain spike, SW-73, in `docs/architecture/nest-nx-spike.md`. Section 14 records what
this design takes from it; nothing else here depends on a toolchain choice.

## Contents

1. Nx layout
2. Context map
3. Names
4. NestJS modules
5. Scopes and run-time context
6. MCP tools
7. CQRS and the domain model
8. Transactions
9. Tests
10. The file map
11. Where every current concept goes
12. `CLAUDE.md` and repo skills
13. Phases at a glance
14. Toolchain decisions from the spike

---

## 1. Nx layout

### 1.1 Workspace tree

```
apps/
  tui/                  the player's terminal app (ink) on a Nest application context
  mcp-server/           the MCP stdio server for one session
  mcp-server-e2e/       end-to-end specs: the golden session, MCP stdio and the tools/list snapshot
  module-check/         the module authoring CLI (a Nest application context, arguments by parseArgs)
libs/
  audit/  rules/  characters/  combat/  checks/  campaigns/  narrative/  game-systems/  play/
    src/
      domain/             types and schemas, pure rules, later aggregates, entities, value objects, events
      application/        services, ports (abstract classes), later commands, queries and handlers
      infrastructure/     persistence (SQLite, later Drizzle), file loaders, adapters
      presenters/mcp/     <area>.tools.ts and dto/: the GM's tools are this library's controllers
      testing/            fakes, seeds and fixtures for specs (entry point @storywarden/<lib>/testing)
      bundled-systems/    game-systems only: specs that need a loaded system module (2.2)
      <context>.module.ts the library's one Nest module
      index.ts            the public API: re-exports only
  core/                   config, database, ai, filesystem, mcp (one library, several entry points)
  shared/                 domain (shared kernel and domain bases), util, testing
  plugins/dnd5e-srd-v1/   the advancement provider of the D&D 5e SRD modules
systems/                  versioned game system modules (content, unchanged)
tools/architecture/       specs that pin the workspace rules (tags, layer rule); added by SW-76
eslint/                   layers.mjs (the layer rule, SW-76) and the local rule no-type-import-injection (SW-74)
```

There is no `src/` and no `tests/` folder at the end of phase 1.

### 1.2 Projects

| Project folder              | Nx project name                    | Tags                                 | Entry points (import paths)                                                       |
| --------------------------- | ---------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------- |
| `apps/tui`                  | `@storywarden/tui`                 | `scope:tui`, `type:app`              | none                                                                              |
| `apps/mcp-server`           | `@storywarden/mcp-server`          | `scope:mcp-server`, `type:app`       | none                                                                              |
| `apps/mcp-server-e2e`       | `@storywarden/mcp-server-e2e`      | `scope:mcp-server`, `type:e2e`       | none                                                                              |
| `apps/module-check`         | `@storywarden/module-check`        | `scope:module-check`, `type:app`     | none                                                                              |
| `libs/audit`                | `@storywarden/audit`               | `scope:audit`, `type:feature`        | `@storywarden/audit`, `@storywarden/audit/testing`                                |
| `libs/rules`                | `@storywarden/rules`               | `scope:rules`, `type:feature`        | `@storywarden/rules`, `/testing`                                                  |
| `libs/characters`           | `@storywarden/characters`          | `scope:characters`, `type:feature`   | `@storywarden/characters`, `/testing`                                             |
| `libs/combat`               | `@storywarden/combat`              | `scope:combat`, `type:feature`       | `@storywarden/combat`, `/testing`                                                 |
| `libs/checks`               | `@storywarden/checks`              | `scope:checks`, `type:feature`       | `@storywarden/checks`, `/testing`                                                 |
| `libs/campaigns`            | `@storywarden/campaigns`           | `scope:campaigns`, `type:feature`    | `@storywarden/campaigns`, `/testing`                                              |
| `libs/narrative`            | `@storywarden/narrative`           | `scope:narrative`, `type:feature`    | `@storywarden/narrative`, `/testing`                                              |
| `libs/game-systems`         | `@storywarden/game-systems`        | `scope:game-systems`, `type:feature` | `@storywarden/game-systems`, `/testing`                                           |
| `libs/play`                 | `@storywarden/play`                | `scope:play`, `type:feature`         | `@storywarden/play`, `/testing`                                                   |
| `libs/core`                 | `@storywarden/core`                | `scope:core`, `type:core`            | `@storywarden/core/config`, `/database`, `/ai`, `/filesystem`, `/mcp`, `/testing` |
| `libs/shared`               | `@storywarden/shared`              | `scope:shared`, `type:shared`        | `@storywarden/shared/domain`, `/util`, `/testing`                                 |
| `libs/plugins/dnd5e-srd-v1` | `@storywarden/plugin-dnd5e-srd-v1` | `scope:plugins`, `type:plugin`       | `@storywarden/plugin-dnd5e-srd-v1`                                                |
| `tools/architecture`        | `@storywarden/architecture`        | `scope:tooling`, `type:tooling`      | none                                                                              |
| `.` (the workspace root)    | `codex-dm`                         | `scope:tooling`, `type:tooling`      | none                                                                              |

Rules for names and paths:

- Every import between projects uses an `@storywarden/...` path. Imports inside a project are
  relative and carry no `.js` suffix (`./combat.service`, not `./combat.service.js`).
- An import path names a project's entry point, never a file inside it:
  `@storywarden/combat`, never `@storywarden/combat/src/application/combat.service`. Nothing
  imports an app or an e2e project; they have no entry points. The `exports` maps leave any other
  path unresolved for `tsc`, and lint rejects it: `@nx/enforce-module-boundaries` skips an import
  it cannot resolve to a project, so `eslint/layers.mjs` allows `@storywarden/*` imports only of
  the entry points the projects' `package.json` files export (SW-76).
- `core` and `shared` are one project each with several entry points, because their parts are
  small and change together; a context library has one main entry point. Each entry point is an
  `index.ts` in its folder (`libs/core/src/database/index.ts`), which only re-exports.
- A package name has at most one `/`, so the plugin is `@storywarden/plugin-dnd5e-srd-v1`, not
  `@storywarden/plugins/dnd5e-srd-v1`. A second plugin is a sibling folder under `libs/plugins/`.
- Nx project names equal the import paths (Nx 24 names a project after its `package.json` name),
  so commands read `nx test @storywarden/combat`.
- The workspace root is the project `codex-dm`. It lints the tooling (`tools/build/`, `eslint/`,
  the config files) and type-checks `tools/build/` and the config files that
  `tsconfig.tools.json` includes. It imports no project, and carries the tooling tags so that
  every project has one `scope:` and one `type:` tag (SW-76).

The import paths resolve through the TS solution setup Nx 24 generates (section 14): npm
workspaces, TypeScript project references kept current by `nx sync`, and one `package.json` per
project whose `exports` map each entry point to its source (`"."` → `./src/index.ts`,
`"./testing"` → `./src/testing/index.ts`, `"./database"` → `./src/database/index.ts`). Libraries
are not buildable: each app bundles the libraries it imports from source.

### 1.3 Granularity: one library per bounded context

Decision: **one Nx library per bounded context, with the four layers as folders inside it**, as in
the owner's `alarms` app. Not one library per layer.

Why:

- One feature stays in one folder. That is the readability goal of the whole project.
- Four libraries per context would mean about 40 projects, each with its own `package.json`,
  tsconfig files and lint target, and imports between the layers of one context would go through
  public entry points. The layer split is a rule about folders, not about deployable units.
- A library per layer only buys enforcement, and section 1.6 gets the same enforcement with one
  lint rule.

Example: combat's service and its Drizzle repository both live in `libs/combat`
(`src/application/combat.service.ts`,
`src/infrastructure/persistence/drizzle-combat-state.repository.ts`), and from phase 2 the service
reaches the repository through the port in `src/application/ports/`.

### 1.4 Tags and dependency constraints

Every project has exactly one `scope:` tag and one `type:` tag. `@nx/enforce-module-boundaries`
gets these constraints, in `eslint.config.mjs` since SW-76:

```js
depConstraints: [
  // What kind of project may depend on what kind.
  { sourceTag: 'type:app', onlyDependOnLibsWithTags: ['type:feature', 'type:core', 'type:shared'] },
  { sourceTag: 'type:e2e', onlyDependOnLibsWithTags: ['type:feature', 'type:core', 'type:shared'] },
  {
    sourceTag: 'type:feature',
    onlyDependOnLibsWithTags: ['type:feature', 'type:core', 'type:shared', 'type:plugin']
  },
  { sourceTag: 'type:plugin', onlyDependOnLibsWithTags: ['type:feature', 'type:shared'] },
  { sourceTag: 'type:core', onlyDependOnLibsWithTags: ['type:core', 'type:shared'] },
  { sourceTag: 'type:shared', onlyDependOnLibsWithTags: ['type:shared'] },
  { sourceTag: 'type:tooling', onlyDependOnLibsWithTags: [] },

  // Which context may depend on which: the old layout's domain allowlist with the new names.
  { sourceTag: 'scope:audit', onlyDependOnLibsWithTags: ['scope:core', 'scope:shared'] },
  {
    sourceTag: 'scope:rules',
    onlyDependOnLibsWithTags: ['scope:audit', 'scope:core', 'scope:shared']
  },
  {
    sourceTag: 'scope:characters',
    onlyDependOnLibsWithTags: ['scope:audit', 'scope:rules', 'scope:core', 'scope:shared']
  },
  {
    sourceTag: 'scope:combat',
    onlyDependOnLibsWithTags: ['scope:characters', 'scope:audit', 'scope:core', 'scope:shared']
  },
  {
    sourceTag: 'scope:checks',
    onlyDependOnLibsWithTags: ['scope:characters', 'scope:audit', 'scope:core', 'scope:shared']
  },
  {
    sourceTag: 'scope:campaigns',
    onlyDependOnLibsWithTags: ['scope:characters', 'scope:audit', 'scope:core', 'scope:shared']
  },
  {
    sourceTag: 'scope:narrative',
    onlyDependOnLibsWithTags: [
      'scope:characters',
      'scope:audit',
      'scope:campaigns',
      'scope:core',
      'scope:shared'
    ]
  },
  {
    sourceTag: 'scope:game-systems',
    onlyDependOnLibsWithTags: [
      'scope:characters',
      'scope:combat',
      'scope:checks',
      'scope:narrative',
      'scope:rules',
      'scope:plugins',
      'scope:core',
      'scope:shared'
    ]
  },
  {
    sourceTag: 'scope:play',
    onlyDependOnLibsWithTags: ['type:feature', 'scope:core', 'scope:shared']
  },
  {
    sourceTag: 'scope:plugins',
    onlyDependOnLibsWithTags: ['scope:characters', 'scope:rules', 'scope:shared']
  },
  { sourceTag: 'scope:core', onlyDependOnLibsWithTags: ['scope:shared'] },
  { sourceTag: 'scope:shared', onlyDependOnLibsWithTags: [] },
  { sourceTag: 'scope:tooling', onlyDependOnLibsWithTags: [] },

  // Apps.
  { sourceTag: 'scope:tui', onlyDependOnLibsWithTags: ['scope:play', 'scope:shared'] },
  {
    sourceTag: 'scope:mcp-server',
    onlyDependOnLibsWithTags: ['type:feature', 'scope:core', 'scope:shared']
  },
  {
    sourceTag: 'scope:module-check',
    onlyDependOnLibsWithTags: ['scope:game-systems', 'scope:core', 'scope:shared']
  }
];
```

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

The context graph stays acyclic: `audit` ← `rules` ← `characters` ← {`combat`, `checks`,
`campaigns`} ← `narrative` ← `game-systems` ← `play`. A new edge is one tag in one constraint and
must keep the graph acyclic; `@nx/enforce-module-boundaries` reports a cycle with the file chain.

Spec files count: Nx builds the project graph from every file in a project, including specs and
`testing/`. A spec may not import a project its own project may not depend on. Section 9.4 lists
the specs SW-76 changed for this.

### 1.5 The shared kernel

`@storywarden/shared/domain` holds what several contexts' domains use as their common language:

| File (in `libs/shared/src/domain/`)                                                | Holds                                                                    | Arrives                   |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------- |
| `visibility.ts`                                                                    | `Visibility` and `mostRestrictiveVisibility`                             | phase 1 move              |
| `runtime-subject.ts`                                                               | `RuntimeSubjectRef`, `RuntimeSubjectKind` and their schemas              | phase 1 move              |
| `pack-scoped-ref.ts`                                                               | `PackScopedRef` and `packScopedRefSchema`, taken out of `rules.types.ts` | SW-76                     |
| `play-context.ts`                                                                  | `SystemModulePin`, `CampaignContext`, `SessionContext`, `TurnMetadata`   | SW-77 (see 5.2)           |
| `aggregate-root.ts`, `versioned-aggregate-root.ts`, `value-object.ts`, `entity.ts` | domain bases (section 7)                                                 | SW-77, completed in SW-91 |

Only types that at least two contexts' `domain/` folders need go here. A type that one context
owns and others merely mention stays with its owner and is imported with `import type`.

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

- Nothing outside `presenters/` imports it, except the library's module file and `index.ts`.
- No layer imports its library's `index.ts` or module files (`..`, `../index`,
  `../combat.module`), which re-export or wire every layer.
- Only spec files (`*.spec.ts`, `*.spec.tsx`) and `testing/` folders import a `testing/` folder or
  an `@storywarden/*/testing` entry point.
- Spec files are exempt from the layer table: a spec may import any layer of its own library.

Three decisions beyond the issue's wording, with reasons:

- **A domain may import `@storywarden/shared/util`.** Its helpers (JSON pointer paths, error
  messages, JSON Schema compilation, `promiseTry`) do no I/O and import no other project, like
  `zod`. Five domain files already use the JSON pointer helpers (`advancement.types.ts`,
  `character-summary.ts`, `character-state.types.ts`, `summed-value-evaluator.ts`,
  `check.types.ts`); moving them into the shared kernel would mix language helpers with the
  common domain language.
- **A domain may import another context's types with `import type`.** Taking every type that one
  domain mentions from another context into the shared kernel would turn `shared` into a dumping
  ground. Types are erased at run time and add no coupling of behaviour. Value imports (schemas,
  functions, classes) of other contexts stay forbidden in `domain/`. Example:
  `combat.types.ts` imports `type EffectExpiryContext` from `@storywarden/characters`, and takes
  `runtimeSubjectRefSchema` from `@storywarden/shared/domain`.
- **Presenters may import `domain/`.** A tool's DTO schemas describe domain values
  (`RuntimeSubjectRef`, `Visibility`), and forbidding the import would only force pass-through
  re-exports in `application/`.

Enforcement (SW-76): a small generator, `eslint/layers.mjs`, builds one flat-config block per
layer with `@typescript-eslint/no-restricted-imports` patterns: regular expressions on relative
paths (`^(?:\.\./)+(?:application|infrastructure|presenters)(?:/|$)` for `domain/`, and so on),
on `@storywarden/*` paths (`allowTypeImports: true` for the domain's cross-project rule) and on
packages. A relative path names a layer folder only when it climbs out of its own layer, so the
patterns hold as long as no folder inside a layer carries a layer's name. The same blocks carry
the testing rule, the entry-point rule of 1.2, and `SPEC_ONLY_FOLDERS`, which lets only specs
import play's `application/module-examples/` (2.2). The pattern against a library's root files
holds as long as no `index.ts` or module file inside a layer has a folder next to it. A file gets
one setting of the rule, from the last block that matches it, so each block carries every pattern
for its files. No lint plugin is needed. `tools/architecture/` pins it (9.6).

Two limits. An e2e project is test code throughout, so the testing rule leaves `apps/*-e2e/`
out; only the entry-point rule applies there. And `no-restricted-imports` sees only static
`import` and `export … from` statements: a dynamic `import()` passes it. No source file uses a
dynamic import today, and review keeps it that way.

Staging: in phase 1 every repository interface still sits in the same file as its SQLite class,
in `infrastructure/`, and some services call loaders directly. So the rule "`application/` and
`presenters/` do not import `infrastructure/`" starts per library: `eslint/layers.mjs` exports
`LIBRARIES_WITH_PORTS`, empty after SW-76; SW-78 added audit and rules, SW-79 game-systems, SW-80
characters, SW-81 combat and checks, SW-82 campaigns and narrative. Each phase 2 issue moved its
context's repository interfaces to `application/ports/` and put its loaders behind ports or
providers, then added its library to the list. SW-83 put play's file reads behind ports and
deleted the list, so the rule applies to every library. Every other part of the layer rule applies
to every library from SW-76 on.

---

## 2. Context map

### 2.1 Where every current folder goes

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

### 2.2 Decisions in the context map

- **Encounter entities belong to `characters`.** An encounter entity is a runtime subject like a
  character: it has resources, effects and recovery, and checks read its sheet through
  `RuntimeSubjectSheets`. Combat only references it by `RuntimeSubjectRef`. Moving it to combat
  would add the edges `checks` → `combat` and `combat` → `rules` and split the runtime-subject
  model in two. The cost is that the `CombatantRemoval` port stays (characters owns it, combat
  implements it; see 5.4).
- **Checkpoint saving moves to `campaigns` in SW-82.** `saveSessionCheckpoint` needs sessions,
  checkpoints, the event log and the campaign's characters, and no live-session state. In phase 1
  it stays in `play`, because it still takes a `CampaignScope`, which lives in `play`.
- **The campaign studio is split by layer.** The studio service (drafts and canon) is
  `campaigns`; the draft agent, which calls the AI runtime, is `play` (`application/studio/`),
  next to the GM agent. Agents live with the use case that runs them.
- **The tool server is `play`.** It assembles the tools of one session from every context, so only
  `play` may own it. Its pieces: the launch command and its arguments
  (`application/tool-server/launch.ts`), the turn context file
  (`infrastructure/turn-context-file.ts`) and, until SW-85, the persistent tool registry.
- **Module authoring is `game-systems`, the example harness is `play`.** The checker and example
  loading and validation are static checks of a module directory: `game-systems`
  (`application/authoring/`). Running an example executes mechanics on a real database through
  characters, combat, checks and campaigns, which is what `play` composes; it is used only by specs
  today. Keeping it in `play` also keeps the authoring-only invariant structural: nothing in the
  runtime path imports `application/module-examples/`, and the game-systems loader has no
  examples section (`SPEC_ONLY_FOLDERS` in `eslint/layers.mjs` lets only specs import
  `module-examples/`).
- **Specs that load a real system module live where loading is allowed.** Only `game-systems`
  and `play` may import the loader. A context that `game-systems` depends on (`characters`,
  `combat`, `checks`, `narrative`, `rules`) may not, so its specs that load `example-fantasy` or
  `dnd5e-basic`, and the content specs of the bundled `dnd5e-basic` module, live in
  `libs/game-systems/src/bundled-systems/`. They are integration specs of characters against real
  modules; unit specs of characters stay next to their subjects. Specs in `play` load modules in
  place, next to their subjects.

### 2.3 The tool areas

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

### 2.4 Plugins

Only `game-systems` imports a plugin, in one file:
`libs/game-systems/src/infrastructure/built-in-advancement-providers.ts`. From SW-79 on:

- `characters` owns the port `AdvancementProviders` (`application/ports/advancement-providers.port.ts`),
  an abstract class with `abstract readonly registry: AdvancementDerivedStateProviderRegistry`.
  `AdvancementDerivedStateService` injects it.
- `game-systems` provides `BuiltInAdvancementProviders`, which implements that port with the
  registry built from the plugins. The loader and module validation inject it directly.
- `ContextPortsModule` aliases the port to it (5.4), because `characters` may not import
  `game-systems`.

No other context imports a plugin, so the invariant "system-specific code is registered at wiring
time, and the domains never import a provider" keeps holding. A plugin's spec builds its own
registry with `withLookupCheck` from `@storywarden/characters` instead of importing game-systems.

---

## 3. Names

### 3.1 File suffixes

A file holds one main thing, and its name says the role: `<name>.<role>.ts`, kebab-case. The class
in it repeats the role (`combat.service.ts` holds `CombatService`). The list is closed: a role
that is not in it gets a plain file name equal to its class in kebab-case (`combatant-remover.ts`
holds `CombatantRemover`), as Nest's `class` and `provider` schematics do.

| Suffix           | Layer                                                                         | Holds                                                                          | Example in this repo                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.module.ts`     | library root                                                                  | the library's Nest module                                                      | `combat.module.ts` → `CombatModule`                                                                                                                   |
| `.service.ts`    | `application/`                                                                | an application service: the facade presenters call                             | `combat.service.ts` → `CombatService`                                                                                                                 |
| `.repository.ts` | `application/ports/`                                                          | a repository port, an abstract class                                           | `ports/combat-state.repository.ts` → `CombatStateRepository`                                                                                          |
| `.repository.ts` | `infrastructure/persistence/`                                                 | its adapter, prefixed by the technology                                        | `sqlite-combat-state.repository.ts` → `SqliteCombatStateRepository`; in phase 3 `drizzle-combat-state.repository.ts` → `DrizzleCombatStateRepository` |
| `.port.ts`       | `application/ports/`                                                          | any other port, an abstract class named for what it provides, without a suffix | `ports/combat-system-source.port.ts` → `CombatSystemSource`; `ai/agent-runtime.port.ts` → `AgentRuntime`                                              |
| `.command.ts`    | `application/commands/`                                                       | a command                                                                      | `start-combat.command.ts` → `StartCombatCommand`                                                                                                      |
| `.query.ts`      | `application/queries/`                                                        | a query                                                                        | `get-combat-state.query.ts` → `GetCombatStateQuery`                                                                                                   |
| `.handler.ts`    | next to its command or query; event handlers in `application/event-handlers/` | a command, query or event handler                                              | `start-combat.handler.ts` → `StartCombatHandler`; `event-handlers/combat-started.handler.ts` → `CombatStartedHandler`                                 |
| `.event.ts`      | `domain/events/`                                                              | a domain event, past tense                                                     | `combat-started.event.ts` → `CombatStartedEvent`                                                                                                      |
| `.saga.ts`       | `application/sagas/`                                                          | a saga                                                                         | not used yet (7.6)                                                                                                                                    |
| `.factory.ts`    | `domain/factories/`                                                           | a factory of an aggregate                                                      | `campaign.factory.ts` → `CampaignFactory`                                                                                                             |
| `.read-model.ts` | `domain/read-models/`                                                         | a query's answer                                                               | `combat-snapshot.read-model.ts` → `CombatSnapshotReadModel`                                                                                           |
| `.mapper.ts`     | `infrastructure/persistence/`                                                 | converts between an aggregate and its rows                                     | `combat-session.mapper.ts` → `CombatSessionMapper`                                                                                                    |
| (none)           | `domain/`                                                                     | an aggregate, an entity                                                        | `combat-session.ts` → `CombatSession`; `combatant.ts` → `Combatant`                                                                                   |
| (none)           | `domain/value-objects/`                                                       | a value object                                                                 | `dice-expression.ts` → `DiceExpression`                                                                                                               |
| `.error.ts`      | `domain/`                                                                     | a domain error                                                                 | `creation-step-has-no-options.error.ts` → `CreationStepHasNoOptionsError`                                                                             |
| `.types.ts`      | any                                                                           | types and zod schemas of one concept, no class                                 | `combat.types.ts`, `progression-record.types.ts`                                                                                                      |
| `.loader.ts`     | `infrastructure/`                                                             | reads and parses files                                                         | `combat-definitions.loader.ts`, `system-module.loader.ts`                                                                                             |
| `.tools.ts`      | `presenters/mcp/`                                                             | an MCP tool class: the GM's controller                                         | `combat.tools.ts` → `CombatTools`                                                                                                                     |
| `.dto.ts`        | `presenters/mcp/dto/`                                                         | tool input and output schemas                                                  | `dto/narrative.dto.ts`                                                                                                                                |
| `.decorator.ts`  | `libs/core/src/mcp/`                                                          | a decorator                                                                    | `tool.decorator.ts`                                                                                                                                   |
| `.spec.ts(x)`    | next to its subject                                                           | a spec                                                                         | `combat.service.spec.ts`                                                                                                                              |

More rules:

- A subject with several specs gets `<subject>.<aspect>.spec.ts`:
  `system-module.loader.capabilities.spec.ts`.
- The collaborators of a split class live in a folder named after the main file, with the role's
  dot as a hyphen: `sqlite-turn.repository.ts` and `sqlite-turn-repository/`,
  `combat.service.ts` and `combat-service/`. Files inside keep the names they have today.
- Apps keep their file names: React components and hooks do not take Nest suffixes.
- Phase 1 renames files only. The class names change in the phase 2 issue of each library, so
  that every class matches its file (`sqlite-event-log.repository.ts` → `SqliteEventLogRepository`).
  The file map's notes list every class that changes (`class SqliteEventLog → SqliteEventLogRepository in SW-78`).

### 3.2 Old names in code and in data

Code identifiers use the new context names: `Combat` for `Cadence`, `Characters` or `Character`
for `Actors`, `Checks` or `Check` for `Resolution`. Each phase 2 issue renames the identifiers of
its library (classes, types, functions, variables, file and folder names).

These keep their names, because changing them breaks stored data, the module format or the GM's
tool contract:

- persisted values: table and column names, event log kinds (`resolution_resolved`,
  `cadence_*`), progression record kinds;
- the system module format: manifest keys and YAML sections (`cadence`, `resolution`) in
  `systems/`;
- MCP tool names, descriptions and JSON property names (`get_cadence_state`), pinned by the
  `tools/list` snapshot;
- `CharacterScope` and `ScopeCoordinates`: there "scope" means the campaign a character belongs
  to, not a dependency injection scope.

SW-98's final `git grep` for `cadence`, `actors`, `resolution` lists exactly these as deliberate.

---

## 4. NestJS modules

### 4.1 One module per library

Each context library exposes one module, `<Context>Module` in `src/<context>.module.ts`. It lists
every provider of the library and exports only what other libraries inject.

```ts
// libs/rules/src/rules.module.ts (from SW-87; SW-78 writes it with SqliteRulesRepository and
// without RulesTools, see 5.7)
@Module({
  imports: [AuditModule], // RulesTools logs rule lookups to the event log
  providers: [{ provide: RulesRepository, useClass: DrizzleRulesRepository }, RulesTools],
  exports: [RulesRepository, RulesTools]
})
export class RulesModule {}
```

- The module binds ports directly with `{ provide: Port, useClass: Adapter }`. No
  `withInfrastructure` dynamic module: there is one persistence per port, and specs override a
  provider with `Test.createTestingModule(...).overrideProvider(...)`.
- From SW-83, tool classes are providers of their context's module and are exported for `play`,
  which builds the registry from them in the order of `TOOL_PROVIDERS` (section 6). Before SW-83
  they are not providers (5.7).
- Hand-written module classes from today (`AuditModule` with readonly fields, the
  `*CampaignModule` and `*SessionModule` classes) disappear in phase 2. The file map maps each to
  its library root; the phase 2 issue replaces its content with the Nest module or merges it into
  the library's module and deletes the file.
- `index.ts` exports the module, the ports, the public services and the types other libraries
  use. It exports injectable classes as values (`export { CombatService }`), never with
  `export type`, because a class that Nest injects must exist at run time.

Global modules: `ConfigModule` and `DatabaseModule` (core), `CqrsModule.forRoot()` (global by
design, imported once by `PlayModule.forRoot`, 7.7) and the `ContextPortsModule` of section 5.4.
Nothing else is global.

The database connection: `GameDb` is only a TypeScript type, so it cannot be a token.
`DatabaseModule` (SW-77) exports the connection as the abstract class `GameDatabase`
(`libs/core/src/database/game-database.ts`), with one member,
`abstract readonly connection: GameDb`. Every SQLite adapter injects `GameDatabase` by type and
reads `database.connection` in its constructor, as today's classes take `db`. SW-86 adds the
Drizzle client as a second token next to it; nothing uses a string or symbol token for the
database.

Root modules:

- **`PlayModule`** (`libs/play/src/play.module.ts`) is the root of the runtime from SW-77 on. It
  starts with the core modules and `ContextPortsModule`; each phase 2 issue adds its context module
  to its `imports`, and SW-83 adds `play`'s own providers. The apps' root modules import it
  (SW-84, SW-85), and `PlayModule.forRoot` takes the paths each app resolves (`systemsRoot`, and
  `mcpServerEntry`, which it provides as `McpServerEntry`). Specs create its application context
  through play's `testing/` (`openStorywarden`, `createLiveSession`, the example harness).
- **Each app** has one root module that imports what it runs (SW-84, SW-85): `TuiModule`
  (`apps/tui/src/tui.module.ts`) imports `PlayModule`; `McpServerModule.forSession(args)` imports
  `PlayModule` for one session; `ModuleCheckModule` (`apps/module-check/src/module-check.module.ts`)
  imports `GameSystemsModule.forRoot({ systemsRoot })` and, since SW-96, `CqrsModule.forRoot()` for
  the query it dispatches (see "How SW-84 applied it" and "How SW-96 applied it", section 14).
- **`GameSystemsModule` imports no context module**, only core ones, so module-check boots without
  `play` and without the contexts.

### 4.2 Ports are abstract classes

A port is an `abstract class`, so it is both the TypeScript contract and the injection token, and
consumers inject it by type without `@Inject` strings. Nest cannot inject a TypeScript interface:
interfaces are erased, and the emitted parameter type is `Object`, which carries no identity.

```ts
// libs/audit/src/application/ports/event-log.repository.ts (SW-78)
export abstract class EventLogRepository {
  abstract append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: EventMetadata
  ): number;
  abstract listRecent(sessionId: string, limit?: number): AuditEventEntry[];
  abstract listOwnerAudit(sessionId: string): AuditEventEntry[];
}

// libs/audit/src/infrastructure/persistence/sqlite-event-log.repository.ts
@Injectable()
export class SqliteEventLogRepository extends EventLogRepository {
  /* ... */
}
```

Adapters `extends` the port. `strictTypeChecked` includes
`@typescript-eslint/no-unsafe-class-instance-assignment` (typescript-eslint 8.74), which reports
any value used where an instance of a class is expected unless that class or a subclass created
it: an object literal, and an instance of a class that only `implements` the port. Nest's own
wiring (`useClass`, `useValue`, `useExisting`) never trips it, but the scope classes and the specs
hand instances over by hand, so the rule holds for every port. SW-77 changed this from
`implements` (see "How SW-77 applied it", section 14). The rules:

- **A port has abstract members only:** no constructor, no fields, no concrete methods.
- **An adapter extends exactly one port**, calls `super()` first in its constructor, and marks each
  member it implements `override`.
- **A class that serves several ports extends none of them.** `GameSystemRegistry` (5.3) answers
  every system port. Each port gets a thin adapter that extends it and delegates to the class, and
  the binding uses `useClass` with that adapter, never `useExisting` with the class (5.4).
- **A value Nest provides under a class token is an instance of that class**, built with `new`
  (`AppConfig`, `DatabaseOptions`), not a plain object of its shape.

`app.get()` and `moduleRef.get()` return `any` for an abstract token, so pass the type:
`app.get<EventLogRepository>(EventLogRepository)`.

Ports that exist today move as follows: each repository interface leaves its SQLite file for
`application/ports/<name>.repository.ts` (the file map's note on each repository names it); each
`ports.ts` splits into one `<name>.port.ts` per port; `AgentRuntime` becomes an abstract class in
`libs/core/src/ai/agent-runtime.port.ts` (SW-77).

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

- **Lint:** a local ESLint rule, `local/no-type-import-injection` in `eslint/` (SW-74, about 40
  lines, no type information needed), reports a constructor parameter of a decorated class whose
  type was imported with `import type`, unless the parameter carries its own `@Inject(token)`. No
  typescript-eslint rule catches this: `strictTypeChecked` does not include
  `consistent-type-imports`, and that rule skips decorated files.
- **Bootstrap:** aliases and unions of a class also lose it in the metadata, and lint cannot see
  them. So every library has a module spec, `<context>.module.spec.ts`, that compiles its module
  with `Test.createTestingModule` and resolves every exported provider (the phase 2 issue of each
  library adds it), and every app has one spec that creates its root module's application context
  (SW-84, SW-85).

---

## 5. Scopes and run-time context

### 5.1 How today's scopes map to NestJS

| Today                                                                                                    | Target                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AppScope` (database, transaction runner, data directory, app-scope modules)                             | the Nest application context of the process: `ConfigModule`, `DatabaseModule` and every context module, all singletons                                   |
| `CampaignScope` (the campaign, its pinned `LoadedSystemModule`, the rules pack, campaign-scope modules)  | no object. Services are singletons and take a `CampaignContext` parameter; definitions come from `GameSystemRegistry` through each context's system port |
| `SessionScope` (session id, `getEventMetadata`, `turnContextAvailable`, `saveCheckpoint`, `ToolsModule`) | no object. Services and tool methods take a `SessionContext` parameter; the rest is in 5.5 and section 6                                                 |
| `AppScope.open(dataFile)` and `close()`                                                                  | `DatabaseModule` opens and migrates in a factory, closes in `onModuleDestroy`; the app calls `app.close()`                                               |
| `createLiveSession` owning its own app scope                                                             | `createLiveSession` creates and closes its own application context                                                                                       |

Decision: **singleton providers everywhere, with the campaign and session passed as values.** No
request-scoped providers (they bubble up to every consumer and skip lifecycle hooks),
and no child application context per session.

### 5.2 The context values

```ts
// libs/shared/src/domain/play-context.ts (SW-77)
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

- A service method that today relies on the campaign scope takes a `CampaignContext`; one that
  relies on the session scope takes a `SessionContext`. Example:
  `combatService.execute(session, command)` instead of a `CadenceService` built with `sessionId`
  and `getEventMetadata`.
- The pin travels with the campaign id, so a context resolves its definitions without reading the
  campaigns table (characters may not depend on campaigns).
- `getEventMetadata` goes away. The turn metadata is `session.turn`, read at the call, so events
  still carry the metadata current at the moment of the append.
- Repositories keep taking plain ids, as today.
- In phase 4 these values travel inside commands and queries:
  `new StartCombatCommand(session, input)`.

The rule for what a context value holds, set after SW-80 (see "How SW-80 applied it", section 14):

- **A context value carries only identity:** the campaign id, the pin, the session id and the
  turn, as the shared kernel's `CampaignContext` and `SessionContext`. No library extends them.
- **Data derived from the pin comes through a port** that `ContextPortsModule` binds (5.4), as the
  system definitions do (5.3).
- **Data that one call uses is an input of that call**, as the draft agent's suggestion is for
  `StartCharacterDraftCommand`.
- **Tests override such data through the port binding**, never through the context.
- **A live session's commands carry the exact session value `OpenLiveSessionCommand` returned**,
  which keys the session's GM and turn in progress in memory; a copy of it is no live session
  ("How SW-97 applied it", section 14).

### 5.3 `GameSystemRegistry` and the system ports

`GameSystemsModule` (SW-79) provides `GameSystemRegistry`. Its `get(pin)` returns the validated
`LoadedSystemModule` of a pin, loading it once per process and caching it by
`systemModuleId@systemModuleVersion`. Loading stays contained under the systems root and uses
`BuiltInAdvancementProviders` (2.4).

Contexts may not import `game-systems` (it imports them). So each context that reads definitions
owns a port: a lookup by pin that returns today's `XSystem` shape. The port file is the one the
phase 1 move gives today's `ports.ts` (`combat-system-source.port.ts`); it holds the abstract class
and its return type.

| Context      | Port (`application/ports/`)                                  | Returns for a pin                         |
| ------------ | ------------------------------------------------------------ | ----------------------------------------- |
| `characters` | `CharactersSystemSource`, split out of `characters.ports.ts` | `CharactersSystem` (today `ActorsSystem`) |
| `combat`     | `CombatSystemSource`                                         | `CombatSystem` (today `CadenceSystem`)    |
| `checks`     | `ChecksSystemSource`                                         | `ChecksSystem` (today `ResolutionSystem`) |
| `narrative`  | `NarrativeSystemSource`                                      | `NarrativeSystem`                         |
| `rules`      | `RulesSystemSource`                                          | `RulesSystem` (today `RulesPackSource`)   |

```ts
// libs/combat/src/application/ports/combat-system-source.port.ts (SW-81)
export abstract class CombatSystemSource {
  abstract get(pin: SystemModulePin): CombatSystem;
}
```

`LoadedSystemModule` has every shape, so `GameSystemRegistry` can answer every port, but it
extends none of them (4.2). Each port gets a thin adapter in game-systems that extends the port and
delegates to the registry:

```ts
// libs/game-systems/src/infrastructure/system-sources/registry-combat-system-source.ts (SW-81)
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

The bindings live in `ContextPortsModule` (5.4).

### 5.4 Ports implemented by a context that depends on the consumer

Some ports point "up" the dependency graph: the system ports above and `AdvancementProviders` (2.4)
are implemented by `game-systems`, and `CombatantRemoval` (owned by `characters`) by combat's
`CombatantRemover`. A Nest module cannot import a module that imports it without `forwardRef`, and
the TypeScript import would be a cycle anyway.

Decision: **`ContextPortsModule`**, a `@Global()` module in `libs/play/src/context-ports.module.ts`
that holds only aliases. `play` already depends on every context, and each context module stays
free of knowing who implements its ports.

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

After SW-83 the module reads (`gameSystems` is the `GameSystemsModule.forRoot({ systemsRoot })`
that `PlayModule` configures and imports too, so both share its providers; see "How SW-79 applied
it", section 14):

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
        // The registry serves every system port, so each port gets its own delegating adapter (5.3).
        { provide: CharactersSystemSource, useClass: RegistryCharactersSystemSource },
        { provide: CombatSystemSource, useClass: RegistryCombatSystemSource },
        { provide: ChecksSystemSource, useClass: RegistryChecksSystemSource },
        { provide: NarrativeSystemSource, useClass: RegistryNarrativeSystemSource },
        { provide: RulesSystemSource, useClass: RegistryRulesSystemSource },
        // Data derived from the pin (5.2); specs replace it through the binding.
        rulesLookups
          ? { provide: CharacterRulesLookups, useValue: rulesLookups }
          : { provide: CharacterRulesLookups, useClass: RegistryCharacterRulesLookups }
      ],
      exports: [
        AdvancementProviders,
        CharactersSystemSource,
        CombatSystemSource,
        ChecksSystemSource,
        NarrativeSystemSource,
        RulesSystemSource,
        CharacterRulesLookups,
        CombatantRemoval
      ]
    };
  }
}
```

Each phase 2 issue's module spec proves that the application context resolves the bindings it
added. A context's own module spec provides the ports its module needs with a small global module
from its own `testing/` folder (for example `provideCombatPorts({ systems })`).

### 5.5 Per-turn and per-call context

Decision: **explicit values everywhere, no async-local context.**

- **Services** take the `CampaignContext` or `SessionContext` of 5.2 as a parameter.
- **Tools**, from SW-83, take the session of the call as the second parameter of every tool
  method (example in 6.1). The repo's own `@Tool` decorator and registry (section 6) make that
  possible, and it keeps one rule for the whole code base: context travels as a value. Before
  SW-83 the tool classes are still built per session (5.7).

  Each path supplies the session when it invokes a tool:
  - the MCP server process builds it from its arguments (campaign, pin, session) and reads the
    turn metadata from the turn context file at each call, as `SessionTools` in
    `apps/mcp-server` does (SW-85). The session's `turn` is read when it is accessed, not when the session is built, so a
    tool that ignores the turn never reads the turn context file (SW-81's
    `SessionScope.sessionContext()`; SW-83 keeps it);
  - the in-process path (the `AgentToolAccess.tools` of a live session, used by in-process
    runtimes and by the scripted runtime in specs) binds each `AgentTool` to the live session, so
    its `invoke(rawInput)` passes the session's current `SessionContext`.

  Concurrent sessions in one process never share state, because no tool holds a session.
  `nestjs-cls` is not used: the spike rules out `@nestjs-cls/transactional` (section 8), so
  nothing else needs it.

- **`turnContextAvailable`** (gates `record_narrative_influence`) is an option of the registry,
  given when the registry is built for a process or a session (6.4).
- **`saveCheckpoint`:** `SceneTools` calls the campaigns checkpoint service directly from SW-82 on
  (2.2), so it is no longer a scope input.

### 5.6 The MCP server process

The process serves exactly one session. `apps/mcp-server/src/main.ts` parses its arguments with
`parseMcpServerArgs` and boots `McpServerModule.forSession(args)`, a dynamic root module that
provides those arguments; the server builds each call's `SessionContext` from them. Every provider
stays a singleton. The arguments stay the same; the launch drops the `tsx` loader (section 14), so
`parseMcpServerArgs` and its spec lose the leading `--import <loader> <entry>`.

### 5.7 Keeping the code green during phase 2

Phase 2 converts the contexts one wave at a time (SW-77, then SW-78 and SW-79, SW-80, SW-81 and
SW-82, SW-83). The rules, set by SW-77:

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
  the scope classes, and no wave edits the shared tool plumbing while others run in parallel.
- **SW-83 finishes it.** It converts `play`, makes the tool classes providers whose methods take
  `(input, session)`, replaces `ToolsModule` with `TOOL_PROVIDERS`, deletes `AppScope`,
  `CampaignScope`, `SessionScope` and `application/scopes/`, and deletes the layer staging list
  (1.6).

One application context and one database connection per process, as today.

### 5.8 Converting a context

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

---

## 6. MCP tools

Decision, from the spike: **the repo keeps its own `@Tool` decorator, tool registry and tool
contract in `libs/core/src/mcp/`, and the MCP server is a thin wrapper over the MCP SDK on a Nest
application context.** Not `@nestjs/mcp`: version 0.0.5 registers tools only by scanning modules
(no list filtered by availability), orders them by module structure instead of an explicit list,
turns every error that is not an `HttpException` into "Internal server error" (today the GM sees
"Character not found: nope"), and requires MCP SDK v2. Its `tools/list` output would be
byte-identical, so it can be revisited after its 0.1 release; that needs its own issue.

### 6.1 Tools are providers in `presenters/mcp/`

From phase 1, every tool class lives in its context's `presenters/mcp/<area>.tools.ts` and uses
`@Tool` from `@storywarden/core/mcp`, rewritten for legacy decorators in SW-74 with the same API
and the same type-level checks (spike, section 6). From SW-83 the tool classes are
`@Injectable()` providers of their context's module, and each tool method takes the call's
`SessionContext` as its second parameter (5.5); until then they are built per session (5.7).

```ts
// libs/combat/src/presenters/mcp/combat.tools.ts (from SW-83)
@Injectable()
export class CombatTools {
  constructor(private readonly combat: CombatService) {}

  @Tool({ name: 'start_combat', description: '...', input: startCombatInput, output: combatOutput })
  startCombat(
    input: z.output<typeof startCombatInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatOutput>> {
    return this.combat.execute(session, { kind: 'start_combat', ...input });
  }
}
```

### 6.2 One list fixes the order

`tools/list` stays identical: names, descriptions, input and output JSON Schemas, and order. The
order is set in one place:

```ts
// libs/play/src/application/tool-server/tool-providers.ts (SW-83)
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

Within a class, tools register in method declaration order, as today. SW-83 replaces `ToolsModule`
with this list: `play` resolves each class from the application context, in this order, and passes
the instances to `createToolRegistry`. The tool-table spec moves from `tools.module.spec.ts` to
`tool-providers.spec.ts` and keeps its assertions: 57 tools with a turn context, 56 without.

### 6.3 One tool contract for both paths

The registry is the one source of the tools, their order and their contract (input parsing,
output validation, error texts), for both paths:

- **MCP path (SW-85):** a provider in `apps/mcp-server`, about 40 lines, builds an SDK `McpServer`
  from the registry, registers each tool in registry order with its Zod schemas, connects the
  stdio transport, and closes the server when the application context closes. Its logger writes
  to stderr (or `logger: false`), because stdout carries the protocol. It replaces today's
  `server.ts` loop and the persistent tool registry of `play`'s tool server.
- **In-process path:** `play` builds the session's `AgentToolAccess.tools` from the same registry,
  each `AgentTool` bound to the session (5.5), with today's `invoke` contract (`invokeTool`: parse,
  call, validate, same error texts).

After SW-85, the specs of the MCP process's registry
(`persistent-tool-registry.*.spec.ts`) move next to the server's session provider in
`apps/mcp-server/src/`, and `testing/mcp-process-registry.ts` to `apps/mcp-server/src/testing/`.
`audit-and-explain-turn.spec.ts` in `play` then calls tools through `play`'s own session registry
(the in-process path), so `play` never imports an app.

The MCP SDK stays on v1. Moving to SDK v2 changes `$schema` in every `tools/list` entry and the
SDK's error texts; it does not depend on Nest and gets its own issue if it is wanted.

### 6.4 Availability

`record_narrative_influence` is listed only when a turn context is available. The rule stays on
the tool (`isAvailable`), as a predicate over the registry's options:
`createToolRegistry(tools, { turnContextAvailable })`. The MCP server sets the option once, from
whether its arguments name a turn context file; the in-process path sets it when it builds the
session's registry, from whether the live session has a turn context.

---

## 7. CQRS and the domain model

Phase 4 converts one context at a time. 7.1 to 7.6 fix what the parallel issues agree on; SW-91
converted checks as the pilot, and 7.7, "Commands, queries and the domain model", holds the
conventions it proved, with its code as the example. Where 7.7 is more precise, it wins.

### 7.1 Layout and naming

```
libs/combat/src/
  application/
    commands/   start-combat.command.ts, start-combat.handler.ts
    queries/    get-combat-state.query.ts, get-combat-state.handler.ts
    event-handlers/  <event>.handler.ts (only work that may run outside the command's transaction)
    ports/      combat-state.repository.ts, combat-system-source.port.ts
  domain/
    events/       combat-started.event.ts
    read-models/  combat-snapshot.read-model.ts
    value-objects/
    combat-session.ts   the aggregate root
    combatant.ts        an entity inside it
```

- A command or query handler sits next to its command or query, in the same folder. An event
  handler sits in `application/event-handlers/` and is named after its event
  (`combat-started.handler.ts` holds `CombatStartedHandler`). The module lists handlers in
  its `providers` directly; no handler arrays in `index.ts` (an `index.ts` only re-exports).
- Commands extend `Command<TResult>` and queries `Query<TResult>` from `@nestjs/cqrs`, with
  readonly constructor fields. The first field is the `CampaignContext` or `SessionContext`.
- Names: `<Verb><Noun>Command`, `<Verb><Noun>Handler`, `Get<Noun>Query`, `<Noun><PastVerb>Event`.
  Examples: `ResolveCheckCommand`, `ResolveCheckHandler`, `CheckResolvedEvent`.

### 7.2 Tools dispatch through the buses

A tool validates its input (the schema does), maps the input and the call's session to a command
or query and dispatches it, then maps the result to its output schema. No domain logic in a tool.

```ts
@Tool({ name: 'resolve_check', /* ... */ })
resolveCheck(input: z.output<typeof resolveCheckInput>, session: SessionContext) {
  return this.commandBus.execute(new ResolveCheckCommand(session, input));
}
```

### 7.3 Handlers, aggregates and events

A command handler loads the aggregate through its repository port, calls one domain method, saves
inside one transaction, and then commits the aggregate's events:

```ts
async execute(command: StartCombatCommand): Promise<CombatMutationResult> {
  const combat = this.transactions.run(() => {
    const loaded = this.publisher.mergeObjectContext(this.combatSessions.load(command.session));
    loaded.startCombat(command.input);
    this.combatSessions.save(loaded, command.session);
    return loaded;
  });
  combat.commit(); // after the transaction committed
  return combat.mutationResult();
}
```

- Save first, commit after the transaction: event handlers never react to a change that rolled
  back.
- Every write that must succeed or fail with the command (audit entries included) happens inside
  the transaction, in the handler or the repository, never in an event handler.
- Domain errors are classes in `domain/` (`*.error.ts`) whose messages are today's error texts,
  unchanged.
- Aggregates change state only through `apply(event)` and `protected on<EventName>()` methods.
  Bundles keep class names (14), because `apply` finds `on<EventName>` by the class name.
- Every aggregate other than combat stores its state (not its events) and publishes domain events.

### 7.4 Event-sourced combat

- **Aggregate:** `CombatSession` (`libs/combat/src/domain/combat-session.ts`), extending
  `VersionedAggregateRoot` from `@storywarden/shared/domain`. Not `Encounter`: progression records
  are numbered per session, and time, travel and rest records share that sequence with encounter
  records, so the stream is the session. Encounters and combatants are entities inside it.
- **Events:** one event class per progression record kind, one to one
  (`combat_started` → `CombatStartedEvent`). The progression records stay the event store: same
  kinds, payloads, validation and sequence, so existing databases replay without a migration.
- **Version:** the session's last sequence number. Saving appends the new events numbered after it,
  in one transaction.
- **Persisting:** in the repository's `save()`, not in a custom event publisher, because
  transactions are synchronous and explicit (section 8).
- **Read model:** the projected state tables stay, as `domain/read-models/`. The repository updates
  them in the same transaction as the append, as today, so a tool reads its own writes.
- **Side effects** of time advance, rounds and rest completion (effect expiry, recovery) run inside
  the same transaction and in today's order, in the command handler through a domain service. Not
  in a saga: sagas are asynchronous and cannot share the transaction.

`VersionedAggregateRoot` (SW-77, in `libs/shared/src/domain/versioned-aggregate-root.ts`) follows
the owner's `Alarm`: `version`, `loadFromHistory(history)` that replays with `fromHistory` and sets
the version to the last position, and no `autoCommit`.

### 7.5 Domain events and the audit event log

The audit event log is a product feature (visibility, `/audit`, turn explanations), not an event
bus. Decision:

- Audit appends stay explicit, inside the command's transaction, through `EventLogRepository`.
  They carry `session.turn` as metadata, as today.
- Domain events are for code that reacts in process and does not need the transaction. Today no
  such work exists; a context adds an event handler only when one appears.
- A domain event never replaces an audit append, and an event handler never writes audit entries.

### 7.6 The GM turn flow

`PlayTurnHandler` (SW-97) orchestrates the turn as one handler, in today's order: start the turn,
build the context packet, run the agent with its tools, finalize the pending narrative influences,
complete or fail the turn. Not a saga: the steps must run in order, a failure must mark the turn
failed and reach the caller, and sagas are fire-and-forget.

### 7.7 Commands, queries and the domain model

The conventions the checks pilot (SW-91) proved, for SW-92 to SW-96. The code they cite is in
`libs/checks/src/`.

**The buses.** `PlayModule.forRoot` imports `CqrsModule.forRoot()` once. `PlayModule` is the root
of every runtime application context: each app's root module imports it, and the live session's
specs and the module example harness create its context directly, so no other module imports
`CqrsModule`. A second `forRoot()` would build a second set of buses. A context module lists its
handlers in `providers` and exports none of them: `CqrsModule` finds every `@CommandHandler`,
`@QueryHandler` and `@EventsHandler` of the application context when it bootstraps. An app whose
root module does not import `PlayModule` (module-check) imports `CqrsModule.forRoot()` itself once
it runs a handler.

**Layout**, as checks has it:

```
libs/checks/src/
  application/
    commands/   resolve-check.command.ts, resolve-check.handler.ts (and save, attack, contest)
                append-resolution.ts       the audit append the four handlers share
    queries/    get-check-profile.query.ts, get-check-profile.handler.ts
    ports/      checks-system-source.port.ts
    check-subjects.ts                      reads the subjects through characters' service
  domain/
    events/         check-resolved.event.ts (and save, attack, contest)
    value-objects/  dice-expression.ts, modifier.ts, check-outcome.ts, check-visibility.ts
    check-resolution.ts, participant-resolution.ts, rolled-total.ts   stateless domain rules
    check-profile-not-found.error.ts, invalid-check-request.error.ts, ...
    check.types.ts                         the request and result data
  presenters/mcp/   checks.tools.ts (dispatches), dice.tools.ts (pure, calls the domain)
  testing/          checks-fixture.ts      openChecks: the handlers on real buses
```

A context with state adds its aggregate and entities to `domain/` and its repository ports to
`application/ports/` (7.1). A helper that several handlers of one folder share sits in that folder,
named for what it does (`append-resolution.ts`).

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

A query may be generic when its answer's type follows from a field:
`GetCheckProfileQuery<K extends CheckProfileKind>` extends `Query<CheckProfileOf<K>>`, and its
handler's `execute<K>(query: GetCheckProfileQuery<K>)` satisfies
`IQueryHandler<GetCheckProfileQuery>`. Every write is a command, every read that a handler or
another context asks for is a query. A tool whose answer is a pure function of its input, which
reads and writes nothing (`roll_dice`), calls the domain directly; there is nothing to dispatch.

**Tools.** A tool class injects `CommandBus` or `QueryBus` instead of a service and holds no logic:
its schema parses the input, the method maps input and session to a command or query and returns
the bus's promise, whose result the registry validates against the output schema:

```ts
@Tool({ name: 'resolve_check', description: '...', input: resolveCheckInput, output: checkResultSchema })
resolveCheck(
  input: z.output<typeof resolveCheckInput>,
  session: SessionContext
): Promise<z.output<typeof checkResultSchema>> {
  return this.commandBus.execute(new ResolveCheckCommand(session, input));
}
```

No `promiseTry` is needed: a handler's `execute` is `async`, and `invokeTool` awaits the method, so
a throw anywhere becomes the call's rejection, with the error's own message.

**Command handlers.** `@CommandHandler(X)`, `implements ICommandHandler<X>`, an `async execute`
that destructures the command. A handler that awaits nothing returns `promiseTry(() => …)`
(`@storywarden/shared/util`) instead, because `@typescript-eslint/require-await` rejects an `async`
method without an `await` and a throw must still reject the bus's promise. It injects the buses,
the ports and the other contexts' services it reads, positionally (an `@Injectable()` takes them
however many there are). In order:

1. Read what the write does not depend on: data that no other call changes, such as the pinned
   module's profiles or definitions. These reads may be awaited: its own context's through its
   queries (`await this.queryBus.execute(new GetCheckProfileQuery(…))`), another context's through
   that context's exported service or port.
2. After the last `await`, in one synchronous segment: load what the write depends on (the
   aggregate, and any state a domain rule checks), run the domain rules (an aggregate's method, or a
   stateless domain function such as `resolveCheck(profile, actor, request)`), and write (save the
   aggregate, append the audit entries). Two or more writes run in one
   `this.transactions.run(() => …)` that also holds those loads, as 7.3 shows, so they succeed or
   fail together; a command whose only write is one statement runs it without `TransactionRunner`,
   because the statement is atomic by itself and section 8 keeps every transaction boundary where it
   was. Checks' handlers read the subjects (`CheckSubjects` over characters' `RuntimeSubjectSheets`),
   resolve and append in one such segment.
3. Publish the domain events, after the write committed: `aggregate.commit()` on an aggregate
   merged with `EventPublisher.mergeObjectContext`, as 7.3 shows, or
   `this.eventBus.publish(new CheckResolvedEvent(session.sessionId, result))` when the context has
   no aggregate. A write that fails publishes nothing.

Why step 2 holds no `await`: before CQRS, each tool's reads and writes ran in one synchronous call.
In a handler, every `await` lets another tool call run, because the MCP SDK starts every request of
a stdin chunk without waiting for the one before (`StdioServerTransport` loops over the buffered
messages, and each request runs on its own promise chain). A handler that loads an aggregate,
awaits, and then saves it could overwrite a change another call saved in between. A synchronous
segment cannot be interleaved: better-sqlite3 runs it to its end, transaction included.

Keep the order in which today's code reads and refuses: an error that today wins over a missing
subject must still win. A rule that ran before the lookups runs before them in the handler
(`assertNoAutomaticParticipant(request)` comes before the contest's subjects are read).

**Aggregates or not.** A context with state loads, changes and saves an aggregate (7.3, 7.4).
Checks holds no state: a resolution reads profiles and sheets and writes only its audit entry, so
it has no aggregate and no repository, and an aggregate with a made-up id would add nothing. Its
rules live in value objects and stateless domain functions. Entities inside an aggregate extend
`Entity` from `@storywarden/shared/domain` (the same entity is the same class with the same id);
roots extend `AggregateRoot` or, for combat, `VersionedAggregateRoot`.

**Value objects** extend `ValueObject` and carry a rule each: `DiceExpression` parses notation and
rolls from a seed, `Modifier` refuses a term that reads no number, `CheckOutcome` refuses success at
a cost on a failure, `CheckVisibility` hides a result when its roll or target is hidden. The
constructor is `private`, static factories validate (`DiceExpression.parse`, `Modifier.of`,
`CheckOutcome.judged`), and getters read the value. A value that crosses a boundary (a tool's
output, an event-log payload, a read model) stays plain data, built from the value objects in a
fixed key order (`modifier.toData()`), because the payload's JSON and the `tools/list` contract
must stay byte-identical. The plain union a value object wraps keeps a name of its own
(`CheckVisibilityLevel`); `Visibility` already names the shared kernel's audit visibility.

**Domain events and the audit log** (7.5, made concrete):

- The audit append stays in the handler, through `EventLogRepository`, with `session.turn` as its
  metadata, read at the append and not before: a request that fails never reads the turn, so a
  corrupt turn context file fails only the writes (5.5). Resolution events carry their turn since
  SW-91 (SW-42's part for checks), rules lookups since SW-96.
- A domain event is named `<Noun><PastVerb>Event`, lives in `domain/events/`, and carries ids and
  plain data (`sessionId`, the result), never a `SessionContext`, whose `turn` may be a getter over
  a file that a later reader would read again.
- No event handler exists until in-process work that does not need the command's transaction
  appears; then it goes to `application/event-handlers/` and never writes audit entries.
- `EventBus.publish` runs the synchronous part of each handler inline, inside the command's call
  stack (and inside its transaction, were it published there). A handler that throws never reaches
  the caller: `@nestjs/cqrs` catches the error, logs it and sends it to `UnhandledExceptionBus`, and
  the TUI, whose context runs with `logger: false`, logs nothing. So a handler must not hold work
  whose failure the command has to report.
- Merge the publisher per instance with `EventPublisher.mergeObjectContext`, never with
  `@Publishable()`: that decorator binds the class to the event bus of the first `CqrsModule` that
  bootstraps in the process (`AggregateRootStorage.mergeContext`), and specs and the module example
  harness create many application contexts in one process.

**Errors** are classes in `domain/` named `<What>Error` in `<what>.error.ts`, with
`override readonly name` and today's message: `CheckProfileNotFoundError`,
`CheckSubjectNotFoundError`, `UnresolvedTermError`, `UnsupportedDiceNotationError`. Several rules of
one kind share a class with a static factory each and a `private` constructor
(`InvalidCheckRequestError.automaticContest()`). Thrown from a handler, the error rejects the bus's
promise and reaches the GM with its message, unchanged.

**Public API.** `index.ts` exports the commands and queries other projects dispatch (play's module
example harness dispatches the resolve commands) and the events other projects handle; handlers,
value objects and errors stay inside. The module exports only what other modules inject: the tool
classes and the ports.

**Tests.**

- Value objects and domain functions: plain specs with the factories, no Nest.
- A library's `testing/` builds its handlers on real buses: checks' `openChecks(profiles, find)`
  calls `Test.createTestingModule` with `CqrsModule.forRoot()`, the command and query handlers, and
  fakes or static adapters for the ports (`createFakeEventLog()`, `StaticChecksSystemSource`), then
  `await moduleRef.init()`, because `CqrsModule` registers the handlers at bootstrap. It subscribes
  to `EventBus` to collect the published events, and `closeChecks` closes the module after each
  test.
- A handler spec drives the handler directly, `moduleRef.get(ResolveCheckHandler).execute(command)`,
  and through the bus, `commandBus.execute(command)`; it checks the result, the audit entries with
  their metadata, and the published events, and that a failed command logs and publishes nothing.
- A tool spec spies on the handler, `vi.spyOn(moduleRef.get(ResolveCheckHandler), 'execute')`, and
  checks the command the tool dispatched, `toHaveBeenCalledWith(new ResolveCheckCommand(…))`, or
  with `toStrictEqual` where an absent field matters. The bus looks `execute` up at each call, so
  the spy sees it.
- The behaviour specs of the old service run through the bus with their assertions unchanged
  (`application/commands/resolution-commands.spec.ts`).
- The module spec imports `CqrsModule.forRoot()` next to the module, calls `init()`, and dispatches a
  command on the real adapters.

---

## 8. Transactions

Decision, from the spike: **an own synchronous `TransactionRunner` port. No
`@nestjs-cls/transactional`.**

Why: Drizzle on better-sqlite3 runs synchronous transactions and turns a nested transaction into a
savepoint, exactly as `runInTransaction` does today. `@nestjs-cls/transactional` assumes
asynchronous work: with the synchronous driver, a `@Transactional()` method returns a promise
while its type stays synchronous, `TransactionHost.withTransaction` takes an async callback (the
case that breaks: writes after the first `await` land outside the transaction), and three of its
propagation modes crash on a synchronous result. During a synchronous transaction no other
JavaScript runs, so no async-local context is needed to find the open transaction: every
statement on the one connection runs inside it.

```ts
// libs/core/src/database/transaction-runner.ts (SW-77)
type SyncWork<T> = () => T extends PromiseLike<unknown> ? never : T;

/** Runs work in one transaction; a nested run becomes a savepoint. The work must be synchronous. */
export abstract class TransactionRunner {
  abstract run<T>(work: SyncWork<T>): T;
}
```

- SW-77 turns today's function type into this abstract class, with a better-sqlite3
  implementation over `runInTransaction`; services inject it by type.
- SW-86 adds `DrizzleTransactionRunner`, which `extends` the port like every adapter (4.2), as
  the spike's sketch does, and runs the work in
  `db.$client.transaction(() => …)()` and throws (rolling back) when the work returns a promise.
  Repositories keep using the root Drizzle instance. While old repositories and Drizzle ones share
  the connection (`drizzle({ client })`), their transactions join each other.
- The contract stays: synchronous, nested calls become savepoints, a failure rolls back only the
  innermost level. An async callback does not compile.
- Transaction boundaries stay exactly where they are today (`docs/architecture/classes-and-modules.md`,
  "Transactions").

Persistence choices that follow from the spike, for SW-86 to SW-90: `drizzle-orm` and
`drizzle-kit` 1.0, pinned to the exact release candidate until 1.0.0 ships; migrations in
drizzle-kit 1.0's folder format with today's `0001_baseline.sql` verbatim as the first migration,
applied by an own small runner (legacy adoption of `schema_migrations`, foreign keys off outside
the transaction, `foreign_key_check` before the commit), not Drizzle's `migrate()`; FTS5 tables and
the two `DEFERRABLE` foreign keys stay hand-written SQL, and every generated table rebuild is
reviewed.

### 8.1 Where the Drizzle schema lives

Decision: **one schema in `libs/core/src/database/schema/`, one file per context's tables**
(`campaigns.schema.ts`, `characters.schema.ts`, …), exported from `@storywarden/core/database`.
Each context's Drizzle adapters import the tables they use from there.

Why: foreign keys cross contexts (a character row references its campaign), and a Drizzle table
that references another must import it. Per-context schema files in each library would make
`characters` import `campaigns`, a cycle. The database also has one migration history, which
`core` already owns (`libs/core/src/database/migrations/`). A context still writes only its own
tables; reading another context's tables in a join stays allowed, as today.

### 8.2 Repositories on Drizzle

SW-86 moved audit's adapters to Drizzle; SW-87 to SW-90 move the other libraries' adapters the same
way, without schema changes. Behaviour stays identical: the same SQL semantics, results, ordering,
error texts and transaction boundaries.

**File layout.**

- The tables are in `libs/core/src/database/schema/<context>.schema.ts`, exported by name from
  `@storywarden/core/database` (`eventLog`, `turns`, `campaigns`, …). An adapter imports the tables
  it reads, another context's included (a reference check, a join); it writes only its own.
- The adapter is `Drizzle<Name>Repository` in `infrastructure/persistence/drizzle-<name>.repository.ts`,
  its collaborators in `drizzle-<name>-repository/`. Move the `sqlite-*` file and folder first
  (`git mv`), then rewrite them, so the history follows. It injects `DrizzleDatabase`, keeps
  `database.db` as `private readonly db: DrizzleDb`, and hands it to its collaborators. The module
  binds the port to it, `testing/index.ts` exports it in place of the `Sqlite*` class, and specs
  build it with `new DrizzleXRepository(drizzleDatabaseOn(db))` (`@storywarden/core/testing`).
- `GameDatabase`, `prepareRowQuery`, `prepareExistsQuery` and `GameDb` are for the raw-SQL adapters
  that remain; a converted adapter uses none of them.

**Writing queries.**

- Build each query where it runs, on the root client:
  `this.db.select({ … }).from(turns).where(eq(turns.id, id))`. Values are typed against the
  columns. Do not cache prepared statements in the constructor as the raw-SQL adapters did:
  compiling a query costs microseconds, and a query built where it runs reads like the SQL it
  replaces.
- Run every query through core's helpers: `selectRows(query, shape)`, `selectRow(query, shape)`
  (`undefined` when no row matches), `selectExists(query)` and `runStatement(statement)`. Never
  call `.all()`, `.get()` or `.run()` yourself. Drizzle wraps a failed statement's error in a
  `DrizzleQueryError` whose message is the SQL; the helpers rethrow the driver's error, so callers
  keep reading `FOREIGN KEY constraint failed` or `database is locked`, and checks of `error.code`
  (rules' FTS syntax errors) keep working.
- Select explicit fields named as the old SQL aliases (`{ eventId: eventLog.id, … }`), and pass the
  zod row schema of the old query with its label as `shape`: every row is still checked, so
  `Unexpected <label> row read from the database: …` stays, and so does the check of a column the
  database does not constrain (`event_log.visibility`).
- An insert names the columns the old `INSERT` named. Drizzle writes every column: `NULL` for an
  omitted nullable one, and the schema's default for an omitted one with a default, which the
  schema spec pins to the database's. Take an inserted id from `lastInsertRowid` as before. Use
  `.returning({ … })` only where the old SQL had `RETURNING` (combat's progression repository),
  and read it through `selectRow` or `selectRows`.
- Conflict clauses keep their exact semantics:
  - `ON CONFLICT (a, b) DO UPDATE SET c = excluded.c` becomes
    ``.onConflictDoUpdate({ target: [t.a, t.b], set: { c: sql`excluded.c` } })``, with every
    `excluded.` reference and every other `SET` term (`` updatedAt: sql`CURRENT_TIMESTAMP` ``) of
    the old statement.
  - `INSERT OR REPLACE` and `INSERT OR IGNORE` stay whole raw statements,
    ``runStatement({ run: () => this.db.run(sql`INSERT OR REPLACE …`) })``. `OR REPLACE` deletes
    the conflicting row first, so its `ON DELETE CASCADE` children go too (a replaced
    `compendium_records` row takes its `compendium_facets` with it), which `onConflictDoUpdate`
    does not do, and the insert builder has no `orReplace`. `OR IGNORE` also skips rows that break `NOT NULL` or `CHECK`, while
    `onConflictDoNothing()` skips only uniqueness conflicts.
- An update sets an expression with `sql`: `` completedAt: sql`CURRENT_TIMESTAMP` ``, or
  `` gmResponseEventId: sql`COALESCE(${turns.gmResponseEventId}, ${eventId})` ``.
- Transactions keep their boundaries: `runInTransaction(this.db, () => …)` with the Drizzle client,
  where the raw-SQL adapter had it. Not Drizzle's `db.transaction`, and no `tx` handle passed
  around: on the one connection every statement runs inside the open transaction (section 8).

**When to use raw `sql`.**

- Inside the query builder, for what it has no operator for: `COALESCE(MAX(…), 0) + 1`,
  `CURRENT_TIMESTAMP`, a constant in an existence check (``select({ found: sql`1` })``),
  `COLLATE NOCASE`, and FTS5's `MATCH` and `rank`.
- A raw `sql` field of a select comes back as a `bigint`: better-sqlite3 runs a mapped select with
  safe integers, and only columns decode them. Map it:
  ``sql`COALESCE(MAX(${turns.sequence}), 0) + 1`.mapWith(Number)``.
- The FTS5 tables have no Drizzle table. Select from them with ``.from(sql`rules_sections_fts`)``
  and raw fields. A whole statement in raw SQL, such as an FTS5 insert or delete, runs as
  ``runStatement({ run: () => this.db.run(sql`…`) })``, so it still goes through the helper.

**JSON columns.** They stay `text()` columns, never `text({ mode: 'json' })`, which parses without
a schema and fails with a bare `SyntaxError`. Write `JSON.stringify(value)`; read the text and parse
it with `parseJsonColumn(schema, text, { column, owner })`, or the library's own parser where it has
one (`turn_explanations.state_ids_json`), so the `Invalid <column> stored for <owner>` texts stay. A
text column with a fixed set of values stays a plain `text()` too; zod narrows it as the row is
read.

**Result order.** Translate every `ORDER BY` term, tie-breakers included, in order:
`.orderBy(desc(turnExplanations.createdAt), desc(turnExplanations.eventLogId))`, `asc()` or the bare
column for `ASC`, and keep `.limit(n)`. A query without `ORDER BY` stays without one. The
repository specs, the golden session and the MCP stdio snapshot pin the order.

**Schema changes** (none in SW-87 to SW-90). Change the schema file, then run
`npx drizzle-kit generate --name <change>` from the workspace root (`drizzle.config.ts`), which writes
the next folder into `libs/core/src/database/migrations/`. Review its SQL: a rebuild of
`encounter_states` or `combatant_slot_states` (`__new_<table>`) drops `DEFERRABLE`, and FTS5 tables
are not in the schema, so those migrations are written by hand (`--custom`). The schema spec
(`schema/schema.spec.ts`) fails until the newest snapshot matches the schema, and the migration
runner's spec shows how to test a migration on a copy of the folder.

---

## 9. Tests

### 9.1 Specs sit next to their subject

Decided by the owner: every test is a `*.spec.ts` (`*.spec.tsx` for ink components) next to the
code it tests. There is no top-level `tests/` folder after phase 1.

- A spec's subject is the file it mainly exercises; the file map names each spec's path. Example:
  `tests/domains/cadence/projector.test.ts` → `libs/combat/src/application/combat-projector.spec.ts`.
- Integration specs that drive several classes of one library sit next to the class at the top
  of the flow: `libs/play/src/application/live-session/lifecycle-and-turns.spec.ts`.
- Specs of `characters`, `combat`, `checks`, `narrative` or `rules` that need a loaded system
  module live in `libs/game-systems/src/bundled-systems/`; specs in `play` load modules in place
  (2.2).
- Specs never build paths from `process.cwd()`: Nx runs each project's tests in that project's
  folder. They take the systems root from `@storywarden/game-systems/testing` and other files
  relative to `import.meta.url`.
- Each project has its own `vitest.config.mts` and the `test` target `@nx/vitest` infers. Vitest 5
  on Vite 8 compiles specs with the same Oxc transform and decorator options as the app bundles,
  sets `test.env.FORCE_COLOR = '0'` (Nx forces colours, which breaks the TUI specs that compare
  plain text), and runs files in parallel once SW-100 fixes the flaky TUI frame wait (section 14).

### 9.2 Test support

- **Per library:** `src/testing/` holds the library's fakes, seeds and fixtures. Its `index.ts` is
  the `@storywarden/<lib>/testing` entry point and exports what other projects' specs use.
  Example: `libs/characters/src/testing/seed-runtime-state.ts`.
- **Shared helpers:** `@storywarden/shared/testing` (`defined`, the typed `expect`, `notStubbed`).
- **Core fakes:** `@storywarden/core/testing` (the scripted `AgentRuntime` and the game database
  seeds of 9.4).
- **Fixtures** (YAML, Markdown, JSON) sit in `src/testing/fixtures/` of the library that owns the
  concept: the campaign policy fixtures in `libs/campaigns/src/testing/fixtures/`.
- **Apps:** an app has no entry points, so its helpers sit in `apps/<app>/src/testing/` and only
  its own specs use them.
- A spec in another project imports a library's code through `@storywarden/<lib>` when the library
  exports it, and through `@storywarden/<lib>/testing` otherwise; the `testing/index.ts`
  re-exports what specs elsewhere need (for example the SQLite repositories, which no production
  code outside the library may construct).
- Production code never imports `testing/` (1.6).

### 9.3 End-to-end specs

Nx convention: one e2e project per app, next to it. The tests that drive a whole process live in
**`apps/mcp-server-e2e`** (`implicitDependencies: ["@storywarden/mcp-server"]`, target `e2e`):

| Spec                                            | Today                                                 |
| ----------------------------------------------- | ----------------------------------------------------- |
| `src/golden-session.spec.ts`                    | `tests/e2e/golden-session.test.ts`                    |
| `src/mcp-stdio.spec.ts`                         | `tests/apps/mcp-server/server-stdio.test.ts`          |
| `src/__snapshots__/tools-list.json`             | `tests/apps/mcp-server/__snapshots__/tools-list.json` |
| `src/support/mcp-stdio.ts`, `scripted-codex.ts` | `tests/support/`                                      |

Both launch the real MCP server process from the launch config the Codex adapter gets, which is
what makes them end-to-end; the golden session needs no TUI, so there is no `tui-e2e`.
`.prettierignore` follows the snapshot to its new path. The `e2e` target depends on
`@storywarden/mcp-server:build`, because the specs launch the built server. So does `play`'s
`test` target: `launch.spec.ts` (today `tests/use-cases/tool-server/mcp-server-process.test.ts`)
keeps its check that the launch points at an entry that exists, now the built bundle (spike,
section 5). `npm test` runs `nx run-many -t test e2e`, and CI runs the `e2e` target next to `test`
(section 14), so the regression guards run on every PR.

### 9.4 Specs that need a change for the project graph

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

### 9.5 The regression guards in every phase

| Guard                                           | Phase 0 (today)                              | From phase 1                                                 | From SW-85                                             |
| ----------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| golden session                                  | `tests/e2e/golden-session.test.ts`           | `apps/mcp-server-e2e/src/golden-session.spec.ts`             | unchanged                                              |
| MCP stdio and the `tools/list` snapshot         | `tests/apps/mcp-server/server-stdio.test.ts` | `apps/mcp-server-e2e/src/mcp-stdio.spec.ts`                  | unchanged; the snapshot file stays byte-identical      |
| tool order (57 with a turn context, 56 without) | `tests/tools/tool-table.test.ts`             | `libs/play/src/application/tool-server/tools.module.spec.ts` | `.../tool-server/tool-providers.spec.ts` (from SW-83)  |
| `module:check`                                  | `npm run module:check`                       | same command, the `check-modules` target (SW-74)             | same command, on a Nest application context from SW-84 |

Every PR in every phase runs them, through `npm test` and CI. A PR that has to change a guard's
assertion is wrong unless its issue says the behaviour changes.

### 9.6 Architecture specs

`tests/architecture/*` pinned `eslint/boundaries.mjs` and the `src/` layout, which the move
retired, so SW-75 deleted those four files. SW-76 replaced them with `tools/architecture/`:

- `module-boundaries.spec.ts`: every project has one `scope:` and one `type:` tag, every tag
  meets a constraint and every constraint names only tags that projects carry, the scopes form no
  cycle, the boundary rule covers every project's sources, a forbidden import fails (the TUI
  importing core, a context other than game-systems importing a plugin), and deep imports and
  imports of apps fail while every exported entry point passes.
- `layers.spec.ts`: the layer rule rejects a sample bad import of each kind, a library's root
  files included, and accepts the allowed ones; the testing rule and the module-example rule hold;
  the libraries without ports are exactly the ones the spec lists (a phase 2 issue removes its
  library there, so the staging list of 1.6 only shrinks); and no folder inside a layer carries a
  layer's name, and no index or module file inside a layer has a folder next to it.
- `no-type-import-injection.spec.ts`: the local rule of 4.3.

The specs take the rules from the configuration ESLint resolves out of `eslint.config.mjs`
(`ESLint.calculateConfigForFile`) and lint probe files with them, so they pin what `npm run lint`
applies and import nothing across project folders. Nx's own cycle detection (inside
`@nx/enforce-module-boundaries`) replaces `import-graph.test.ts`.

---

## 10. The file map

[`nest-nx-file-map.csv`](nest-nx-file-map.csv): one row per file under `src/` and `tests/`,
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

---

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

---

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

---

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

---

## 14. Toolchain decisions from the spike

From `docs/architecture/nest-nx-spike.md` (SW-73, merged). SW-74 applies them. Each item names the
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
