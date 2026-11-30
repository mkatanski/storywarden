# Layout and naming

Where a file goes inside a library, what it is called, how projects import each other, and when
to split a file. Read it before you create, move or rename a file. The design and its reasons
are sections 1.6, 3.1 and 3.2 of `docs/architecture/design.md`; `eslint/layers.mjs` enforces the
import rules and `tools/architecture/src/layers.spec.ts` pins them.

## Contents

- The four layers
- The layer rule
- Entry points and imports
- File names
- Splitting a large file
- Names kept from the old layout
- Exceptions to the layout

## The four layers

A library's `src/` has four layer folders, plus support:

| Folder            | Holds                                                                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain/`         | aggregates, entities, value objects (`value-objects/`), domain events (`events/`), read models (`read-models/`), domain errors, types and zod schemas, pure rules                   |
| `application/`    | commands, queries and their handlers (`commands/`, `queries/`), the collaborators handlers share, ports (`ports/`), the few services that remain, rule classes that span aggregates |
| `infrastructure/` | Drizzle repositories (`persistence/`), file loaders and other adapters, each extending one port                                                                                     |
| `presenters/mcp/` | the GM's tool classes and their DTO schemas (`dto/`)                                                                                                                                |
| `testing/`        | fakes, seeds, fixtures and testing modules for specs; `testing/index.ts` is the `/testing` entry point                                                                              |

At the library root: `<library>.module.ts` (the Nest module; play also has
`context-ports.module.ts`) with its `.module.spec.ts`, and `index.ts`, the public API.

Why the split matters: the domain stays testable without Nest, a database or a pinned module;
handlers stay thin; a persistence change touches one adapter.

## The layer rule

| Layer                    | May import inside its library                            | May import from other projects                                                                                               |
| ------------------------ | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `domain/`                | `domain/`                                                | values from `@storywarden/shared/domain` and `/util`; other projects with `import type` only; packages `zod`, `@nestjs/cqrs` |
| `application/`           | `application/`, `domain/`                                | what its project's tags allow                                                                                                |
| `infrastructure/`        | `infrastructure/`, `application/` (its ports), `domain/` | what its project's tags allow                                                                                                |
| `presenters/`            | `presenters/`, `application/`, `domain/`                 | what its project's tags allow                                                                                                |
| `testing/`, specs        | any layer of the library                                 | what the tags allow, plus other projects' `/testing` entry points                                                            |
| module files, `index.ts` | every layer                                              | what its project's tags allow                                                                                                |

And everywhere:

- Only the module files and `index.ts` import `presenters/`.
- No layer imports its library's `index.ts` or module files (`..`, `../index`,
  `../combat.module`): they wire every layer, so the import would be a cycle.
- Only specs (`*.spec.ts`, `*.spec.tsx`) and `testing/` folders import a `testing/` folder or a
  `/testing` entry point.
- Only specs import play's `application/module-examples/`, so authoring examples never reach the
  runtime.

The rule matches relative paths by folder name, so two layout rules keep it sound: no folder
inside a layer carries a layer's name, and no `index.ts`, module or entry file inside a layer has
a folder next to it. It sees static imports only; do not use dynamic `import()` in source files.

What lint cannot see, and review must: a domain rule written in a handler or a tool, a handler
that reaches into another context's tables, or a presenter doing the work of a handler.

## Entry points and imports

- An import from another project names one of its entry points, never a path into its `src/`
  and never an app. Each `package.json` maps its entry points to their `index.ts` in `exports`;
  `tsc` resolves nothing else, and `eslint/layers.mjs` builds the allowed paths from `exports`.
- Imports inside a project are relative, without a `.js` suffix (`./combat.tools`). Code inside
  a library never imports its own entry point.
- An `index.ts` only re-exports. A library exports its module class, its ports (as values: they
  are injection tokens), the services other projects inject (as values, see
  `modules-and-ports.md`), its commands and queries that other projects dispatch, the
  interfaces, data types and functions they use, and its tool classes. Its `Drizzle*` adapters
  and anything only specs elsewhere need go to `testing/index.ts`.
- An app has no entry points; its test helpers sit in `apps/<app>/src/testing/`.

## File names

A file holds one main thing, and its name says its role: `<name>.<role>.ts` in kebab-case, and
the class repeats the role. The list of roles is closed; a role not in it gets a plain file name
equal to its class in kebab-case (`combatant-remover.ts` holds `CombatantRemover`).

| Suffix           | Where                                       | Holds                                          | Example                                                               |
| ---------------- | ------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------- |
| `.module.ts`     | library root, or next to an app's main      | a Nest module                                  | `combat.module.ts` → `CombatModule`; `apps/tui/src/tui.module.ts`     |
| `.command.ts`    | `application/commands/`                     | a command                                      | `start-combat.command.ts` → `StartCombatCommand`                      |
| `.query.ts`      | `application/queries/`                      | a query                                        | `get-combat-state.query.ts` → `GetCombatStateQuery`                   |
| `.handler.ts`    | next to its command or query                | its handler                                    | `start-combat.handler.ts` → `StartCombatHandler`                      |
| `.event.ts`      | `domain/events/`                            | a domain event, past tense                     | `campaign-created.event.ts` → `CampaignCreatedEvent`                  |
| `.read-model.ts` | `domain/read-models/`                       | a query's answer                               | `combat-snapshot.read-model.ts`                                       |
| `.error.ts`      | `domain/`                                   | a domain error                                 | `campaign-not-found.error.ts` → `CampaignNotFoundError`               |
| (none)           | `domain/`                                   | an aggregate or entity                         | `combat-session.ts` → `CombatSession`                                 |
| (none)           | `domain/value-objects/`                     | a value object                                 | `resource-pool.ts` → `ResourcePool`                                   |
| `.repository.ts` | `application/ports/`                        | a repository port, an abstract class           | `combat-state.repository.ts` → `CombatStateRepository`                |
| `.repository.ts` | `infrastructure/persistence/`               | its adapter, prefixed by the technology        | `drizzle-combat-state.repository.ts` → `DrizzleCombatStateRepository` |
| `.port.ts`       | `application/ports/`                        | any other port, named for what it provides     | `combat-system-source.port.ts` → `CombatSystemSource`                 |
| `.mapper.ts`     | `infrastructure/persistence/`               | converts an aggregate to and from rows         | `combat-session.mapper.ts`                                            |
| `.loader.ts`     | `infrastructure/`                           | reads and parses files                         | `campaign-policy.loader.ts`, `system-module.loader.ts`                |
| `.schema.ts`     | `libs/core/src/database/schema/`            | a context's Drizzle tables                     | `combat.schema.ts`                                                    |
| `.service.ts`    | `application/`                              | a service that is not a handler                | `recovery-state.service.ts` → `RecoveryStateService`                  |
| `.tools.ts`      | `presenters/mcp/`                           | an MCP tool class                              | `combat.tools.ts` → `CombatTools`                                     |
| `.dto.ts`        | `presenters/mcp/dto/`, `libs/core/src/mcp/` | tool input and output schemas                  | `narrative.dto.ts`, `common.dto.ts`                                   |
| `.types.ts`      | any                                         | types and zod schemas of one concept, no class | `combat.types.ts`                                                     |
| `.decorator.ts`  | `libs/core/src/mcp/`                        | a decorator                                    | `tool.decorator.ts`                                                   |
| `.spec.ts(x)`    | next to its subject                         | a spec                                         | `character.spec.ts`, `combat-session.encounters.spec.ts`              |

Allowed but unused so far: `.saga.ts` (`application/sagas/`), `.factory.ts`
(`domain/factories/`) and event handlers in `application/event-handlers/`. Add one only with a
real need; the design doc's section 7 says when.

More naming rules:

- A collaborator a handler shares with its siblings may sit in `commands/` or `queries/` with a
  plain name (`combat-changes.ts`, `append-resolution.ts`, `gm-context-sections.ts`).
- A subject with several specs gets `<subject>.<aspect>.spec.ts`
  (`system-module.loader.capabilities.spec.ts`).
- React components and hooks in the TUI keep React names, without Nest suffixes.
- Repository ports end in `Repository`; other ports are named for what they provide, with no
  `I` prefix or `Port` suffix (`AgentRuntime`, `CombatantRemoval`). Adapters are prefixed by
  their technology or source (`Drizzle…`, `FileSystem…`, `Registry…`, `Claude…`, `OpenAi…`).

## Splitting a large file

ESLint caps production code at 400 lines per file and 150 per function, not counting blank lines
and comments (specs, `testing/` and e2e projects are exempt). When code outgrows that:

- Split by responsibility into collaborator classes, not into one class plus free functions that
  take a deps object.
- Keep the file's path and exports stable, so importers do not change, and put the collaborators
  in a folder named after the file, with the role's dot as a hyphen:
  `drizzle-rules.repository.ts` and `drizzle-rules-repository/`. Existing examples:
  `drizzle-turn-repository/` (`TurnQueries`, `TurnCommands`), `drizzle-combat-state-repository/`
  (one class per table), `drizzle-relationship-state-repository/`,
  `drizzle-combat-session-repository/`, game-systems' `system-module-inspection/`.
- Two levels at most: the class and its collaborators. A collaborator owns its queries and never
  builds collaborators of its own; the main class builds its private collaborators and may hand
  one to another.
- A collaborator two classes share, or one a spec must replace, becomes a provider the module
  injects instead.
- Never spread a class instance: its methods live on the prototype, and the spread drops them.

## Names kept from the old layout

Code identifiers use the context names: `Combat` (once "cadence"), `Character` (once "actors"),
`Check` (once "resolution"). These keep the old words on purpose, because renaming them would
break stored data, the module format or the GM's tool contract:

- persisted values: table and column names (`session_cadence_state`), event log kinds
  (`resolution_resolved`, `cadence_*`), progression record kinds;
- the system module format: manifest keys and YAML sections (`cadence`, `resolution`) and the
  game-systems and example-harness identifiers that name them;
- MCP tool names, descriptions and JSON properties (`get_cadence_state`), pinned by the
  `tools/list` snapshot, and texts the GM model reads;
- `CharacterScope` and `ScopeCoordinates`, where "scope" means the campaign a character belongs
  to, not a dependency-injection scope;
- "resolving a check" as plain English (`check-resolution.ts`).

Design doc section 3.2 holds the full list. Do not rename these without a migration of the data
and a new tool contract.

## Exceptions to the layout

- `libs/core/src/` has one folder per entry point (`ai/`, `ai-providers/`, `config/`,
  `database/`, `filesystem/`, `mcp/`, `testing/`) instead of layers. `/ai-providers` holds the
  AI provider adapters, which import the SDKs, apart from `/ai`, so a bundle that never imports
  it carries no SDK. It imports `ai/` (the port, the helpers, each provider's config reader), and
  nothing in `ai/` imports it or an SDK.
- `libs/shared/src/` has `domain/`, `util/` and `testing/`, also entry points.
- `libs/plugins/dnd5e-srd-v1/src/` is flat: one provider and its helpers.
- `libs/game-systems/src/bundled-systems/` holds only specs of other libraries' classes on real
  system modules.
- `audit` has no `presenters/`: it has no tools.
- `libs/play/src/ai-providers/` holds only the `index.ts` of play's `/ai-providers` entry point,
  which re-exports core's `AiModule` for the TUI, which imports only play. It is apart from
  play's main entry point because the MCP server imports that one and must bundle no SDK.
