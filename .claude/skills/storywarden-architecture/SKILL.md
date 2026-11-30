---
name: storywarden-architecture
description: Use this skill before adding, moving, reviewing or debugging code in this repo's apps/ or libs/ - a command, query, handler, aggregate, value object, domain event, port, adapter, Drizzle repository, migration, MCP tool, Nest module wiring, spec or new library - and whenever you ask "where does this file go", "may this library import that one" or "which specs must I run", even if the request never says "architecture". It holds the repo's own conventions that the nestjs and nx skills lack: the context map, the layers, ports and ContextPortsModule, context values, CQRS and event-sourced combat, persistence, the MCP tool order, test helpers and change-impact lists.
---

# Storywarden architecture

How this repo's code is organised: where a file goes, how a library is wired, how a change
travels from a GM tool through a command to the database and the audit log, and which specs
guard it. `docs/architecture/design.md` is the full design with the reasons behind each rule;
where it and this skill disagree, the design doc wins and this skill needs fixing. Framework
facts (NestJS 12, `@nestjs/cqrs`, Nx 24, Vitest) are in the `nestjs` and `nx` skills: load them
too when you write framework code or configuration.

## The repo in one screen

- **Apps** (`apps/`): `tui`, the ink terminal app and a thin client of play; `mcp-server`, the
  stdio MCP server an MCP client starts with no required argument, with play's host tools and the
  session tools, which its `pack-extension` target packs as a Claude Desktop extension;
  `module-check`, which validates the system modules in `systems/`; `mcp-server-e2e`, the specs
  that drive the built server.
- **Context libraries** (`libs/`), one per bounded context, each an Nx project
  `@storywarden/<name>`. Each may import only the ones before it in this chain:
  `audit ← rules ← characters ← {combat, checks, campaigns} ← narrative ← game-systems ← play`
  (narrative imports campaigns; game-systems imports characters, combat, checks, narrative and
  rules; play imports all). `core` (database, config, AI runtime, MCP tool plumbing, contained paths) and `shared`
  (the shared kernel) sit under all of them; `libs/plugins/dnd5e-srd-v1` holds system-specific
  code that only game-systems imports.
- **Inside a library's `src/`**: `domain/`, `application/`, `infrastructure/`,
  `presenters/mcp/`, `testing/`, the Nest module `<library>.module.ts`, and `index.ts`, the
  public API.
- **One Nest application context per process**, every provider a singleton. The campaign or
  session a call is about travels as a value (`CampaignContext`, `SessionContext`), never as
  state in a provider.
- **CQRS everywhere**: every write is a command, every read a query, each with one handler. A
  tool only maps its input to a command or query. Domain rules live in aggregates, entities and
  value objects; combat is event-sourced, the other aggregates are stored as state.
- **Old words kept on purpose**: `cadence` and `resolution` survive in persisted event kinds and
  columns, the system module format, MCP tool names and JSON properties (`get_cadence_state`),
  and `CharacterScope` is about a character's campaign, not DI scopes. Do not "fix" them: they
  are stored data or contracts (design doc, section 3.2).

## Rules that prevent most mistakes

1. **Layers.** `domain/` imports only `domain/`, values only from `@storywarden/shared/domain`
   and `/util`, other projects with `import type`, and no package but `zod` and
   `@nestjs/cqrs`. `application/` adds `domain/`; `infrastructure/` and `presenters/` add
   `application/`. Lint enforces the imports (`eslint/layers.mjs`); it cannot see a domain rule
   that drifted into a handler, so put rules on the aggregate or value object.
2. **Ports are abstract classes** with abstract members only, because Nest injects by class and
   an interface is erased. An adapter `extends` exactly one port. Import an injected class as a
   value, never with `import type`, or the emitted metadata says `Object` and the context fails
   at bootstrap with "Nest can't resolve dependencies".
3. **No provider holds a campaign or session.** A method that needs one takes it as its first
   parameter. Read `session.turn` only where you use it, at the append: it reads the live
   session's turn in progress from memory. The MCP server's client connection, which holds the
   campaign and session it plays, is a value the app holds (`HostConnection`), never a provider.
4. **Tools dispatch, handlers work.** A handler that writes more than once loads, applies the
   rule and writes inside one synchronous `TransactionRunner.run(...)` (it refuses async work,
   because writes after an `await` would escape the transaction), appends the audit entry with
   `session.turn` inside it, and publishes domain events only after it commits.
5. **One `CqrsModule.forRoot()` per application context**, in the root module (`PlayModule`, or
   `ModuleCheckModule`, which runs without play). A context module lists its handlers in
   `providers` and never exports them.
6. **Imports between projects name an entry point** (`@storywarden/combat`,
   `@storywarden/core/database`, `@storywarden/<lib>/testing`), never a path into `src/`. Only
   specs and `testing/` folders import test support. A new dependency edge must keep the chain
   acyclic; a port that a later library implements is bound in play's `ContextPortsModule`.
7. **The tool order is a contract.** `TOOL_PROVIDERS` fixes it, `tool-providers.spec.ts` pins
   it, and the `tools/list` snapshot pins every tool's schema. Change all three together.
8. **Persistence** is a `Drizzle<Name>Repository` in `infrastructure/persistence/` over the
   schema in `libs/core/src/database/schema/`; schema changes ship a reviewed drizzle-kit
   migration.
9. **Specs** never read `process.env` or build paths from `process.cwd()`: Nx runs each
   project's tests in its own folder and loads the developer's `.env`.
10. **Size caps**: 400 lines per production file, 150 per function. Split by responsibility
    into a folder named after the file, keeping the file's path and exports.

## Where a new thing goes

| You add                  | Where                                                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| a command                | `application/commands/<verb-noun>.command.ts` and `<verb-noun>.handler.ts`; the handler in the module's providers |
| a query                  | `application/queries/<get-noun>.query.ts` and `.handler.ts`; its answer in `domain/read-models/` if it is a model |
| an aggregate or entity   | `domain/<name>.ts`                                                                                                |
| a value object           | `domain/value-objects/<name>.ts`                                                                                  |
| a domain event           | `domain/events/<noun-past-tense>.event.ts`                                                                        |
| a domain error           | `domain/<name>.error.ts`                                                                                          |
| a repository port        | `application/ports/<name>.repository.ts`, bound in the module with `useClass`                                     |
| its adapter              | `infrastructure/persistence/drizzle-<name>.repository.ts`                                                         |
| any other port           | `application/ports/<name>.port.ts`                                                                                |
| a table or column        | `libs/core/src/database/schema/<context>.schema.ts`, then `npx drizzle-kit generate --name <change>`              |
| an MCP tool              | a `@Tool` method in `presenters/mcp/<area>.tools.ts`; see `references/mcp-tools.md`                               |
| a spec helper            | `src/testing/`, exported from `testing/index.ts` when another project's specs need it                             |
| system-specific behavior | data in a system module under `systems/`, or code in `libs/plugins/` registered by game-systems                   |
| a library or app         | `references/adding-a-context.md`                                                                                  |

## References

Read the one that matches your task; each starts with a table of contents.

| File                              | Read it when you                                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `references/context-map.md`       | need to know what a library or app owns, its module, ports and entry points, or who may import whom      |
| `references/layout-and-naming.md` | create or move a file: the layers, file suffixes, entry points, splitting a large file, deliberate names |
| `references/modules-and-ports.md` | wire a provider, add a port, depend on another context, or touch an application context                  |
| `references/cqrs.md`              | write a command, query, handler, aggregate, value object or domain event, or change the GM turn          |
| `references/persistence.md`       | write a repository, change the schema, write a migration or use a transaction                            |
| `references/mcp-tools.md`         | add or change a GM tool, its schema or its availability, or touch the MCP server                         |
| `references/testing.md`           | write a spec: where it goes, which helper builds the code under test, the regression guards              |
| `references/adding-a-context.md`  | add a library or an app                                                                                  |
| `references/change-impact.md`     | are about to finish: the specs and docs each kind of change must keep green                              |

## Before you finish

Look up your change in `references/change-impact.md` and run the specs it lists
(`npx nx test @storywarden/<lib> -- <path>`), then the verification set in `CLAUDE.md`. When
your change makes `docs/architecture/design.md`, `CLAUDE.md` or this skill wrong, fix them in
the same change.
