---
name: nestjs
description: Use this skill before writing, moving, reviewing or debugging any NestJS code in this repo, meaning code that imports @nestjs/* or nest-commander, a new module, provider, port, command, query, event handler, saga or aggregate, an app bootstrap, a *.spec.ts for Nest code, or a "Nest can't resolve dependencies" error, even if the request never says "NestJS". It holds current NestJS 12 facts (checked 2026-11-27) that memory gets wrong - modules and dependency injection, abstract-class ports as tokens, dynamic modules, standalone application contexts, lifecycle and shutdown, @nestjs/cqrs with AggregateRoot and event-sourced versioned aggregates, DDD layers inside a feature, nest-commander CLIs, @nestjs/mcp stdio servers, Test.createTestingModule with Vitest and decorator metadata, ESM-only packages and TypeScript 6, and file-name suffixes.
---

# NestJS

Facts here come from the NestJS docs and package sources, checked on 2026-11-27. Your memory
of NestJS is probably older than Nest 12 (ESM-only, Vitest by default) and `@nestjs/cqrs` 12;
trust this skill and the docs over recall, and use context7 (`/nestjs/docs.nestjs.com`) or
`https://docs.nestjs.com/llms.txt` for anything not covered here. The Nest team also publishes
general agent skills (`github.com/nestjs/agent-skills`); where they clash with this repo's
decisions (they discourage barrel files and CQRS in small apps), this repo's decisions win.

## This repo

The repo is moving to an Nx monorepo of NestJS apps and bounded-context libraries.

Decided by the owner:

- **Real NestJS with its full toolbox**: modules, DI, `@nestjs/cqrs`, aggregates, entities,
  value objects and domain events. The terminal app runs on a Nest application context or
  `nest-commander`.
- **Nx**: runnable programs in `apps/`, bounded contexts in `libs/`, boundaries enforced by
  tags and `@nx/enforce-module-boundaries`.
- **Context names**: `campaigns`, `characters`, `combat` (today `cadence`), `checks` (today
  `resolution`), `narrative`, `rules`, `audit`, `game-systems`, `play` (the live session).
- **NestJS file suffixes**: `*.module.ts`, `*.service.ts`, `*.repository.ts`, `*.command.ts`,
  `*.query.ts`, `*.handler.ts`, `*.event.ts`, `*.tools.ts`, `*.dto.ts` and so on.
- **Imports without the `.js` suffix.**
- **ESLint**: only `@typescript-eslint/no-extraneous-class` gets `allowWithDecorator: true`.
  Nothing else is relaxed or disabled.
- **Drizzle ORM** for persistence.
- **Event sourcing only for combat.** Other aggregates store state and publish domain events.
- **Tests colocated** as `*.spec.ts`; no top-level `tests/` folder at the end; e2e tests in Nx
  e2e projects.

The target layout, the suffix list, the module wiring, how the campaign and session scopes map
onto Nest, the MCP tool order and the CQRS conventions are decided in
`docs/architecture/nest-nx-target.md`; where this skill and that document differ, the document
wins. In short: apps `tui`, `mcp-server` (the MCP stdio server for one session) and
`module-check`; one library per context, each one Nest module with `application/`, `domain/`,
`infrastructure/` and `presenters/mcp/` (the GM's MCP tools as its controllers), plus `core`,
`shared` and `plugins`. `references/ddd-feature-layout.md` uses this layout in its examples.

The toolchain comes from the spike (SW-73, `docs/architecture/nest-nx-spike.md`), is recorded in
the target document's section 14, and is in place since SW-74: ESM, rolldown with Oxc per app,
legacy decorators with metadata, Vitest 5 on Vite 8, an own MCP wrapper instead of `@nestjs/mcp`
(SW-85), and `parseArgs` instead of `nest-commander` (SW-84). `references/toolchain.md` has the
details. The code sits in its target layout since SW-75. Since SW-77 the core is on Nest
(`ConfigModule`, `DatabaseModule`, `AiModule`, and one application context of `PlayModule` behind
every runtime entry point); the context libraries follow, one phase 2 issue each. `CLAUDE.md` and
the other files in `docs/architecture/` describe the code as it is.

A trap in today's code that phase 2 must handle: library indexes export services with
`export type` so outsiders cannot construct them. A class that Nest injects by type must be
exported and imported as a value.

## Rules that prevent most bugs

1. **Ports are abstract classes**, bound with `{ provide: Port, useClass: Impl }` and
   injected by type, and adapters `extends` them: this repo's lint rejects anything else where
   the port is expected. An interface cannot be a token. → `references/modules-and-di.md`
2. **Value-import every injected class.** `import type` erases it from decorator metadata and
   DI fails with "argument Function at index [n]". → `references/modules-and-di.md`
3. **Compile Nest code with decorator metadata**: the repo's rolldown bundles and Vitest 5 on
   Vite 8 (both Oxc) do; esbuild, tsx and Vitest on Vite 7 or older do not. Without metadata,
   dependencies are silently `undefined`. → `references/toolchain.md`
4. **One module per bounded context.** Export only what other contexts use. `@Global()` only
   for core infrastructure. Never list another module's provider in your own `providers`.
5. **No Nest log lines on stdout** in the TUI or the MCP server; the default logger writes
   there. Pass `logger: false`, a stderr logger, or `@nestjs/mcp`'s `McpStdioLogger`.
   → `references/application-context.md`
6. **Aggregates change state only through `apply(event)` and `on<EventName>` methods.** Make
   those methods `protected`: `apply` calls them by name, so `private` ones fail
   `noUnusedLocals`. Merge the event publisher, save, then `commit()`. → `references/cqrs.md`
7. **Keep class names** in any bundle (`keepNames` / `keepClassNames`); CQRS finds
   `on<EventName>` by class name.
8. **The domain layer does no I/O** and knows nothing about Drizzle, files or MCP.
   → `references/ddd-feature-layout.md`
9. **`await app.close()`** (or `moduleRef.close()` in tests) so shutdown hooks release the
   database and child processes.
10. **Call `init()` on a testing module before using the buses**: CQRS registers handlers on
    application bootstrap. → `references/testing.md`

## Reference map

Read the file that matches the task; each starts with a table of contents.

| File                                | Read it when you                                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `references/modules-and-di.md`      | add a module or provider, bind a port, use scopes or `ModuleRef`, wire per-session data, write a dynamic module, or debug a DI error |
| `references/application-context.md` | bootstrap an app without HTTP, use lifecycle hooks, handle shutdown, or configure logging                                            |
| `references/cqrs.md`                | write commands, queries, events, handlers, sagas or aggregates, or event-source an aggregate                                         |
| `references/ddd-feature-layout.md`  | decide where a file goes inside a context, or how layers depend on each other                                                        |
| `references/cli-and-mcp.md`         | build a CLI with `nest-commander` or an MCP server on Nest                                                                           |
| `references/testing.md`             | write a `*.spec.ts`, override providers, or make Vitest emit decorator metadata                                                      |
| `references/file-naming.md`         | name a file or class                                                                                                                 |
| `references/toolchain.md`           | touch tsconfig, ESLint, the build, the dev runner, ESM/CJS or TypeScript versions                                                    |

## Versions (checked 2026-11-27)

| Package                                             | Version                                            |
| --------------------------------------------------- | -------------------------------------------------- |
| `@nestjs/core`, `@nestjs/common`, `@nestjs/testing` | 12.6.3                                             |
| `@nestjs/cqrs`                                      | 12.1.3                                             |
| `@nestjs/cli` / `@nestjs/schematics`                | 12.0.15 / 12.0.17 (need TypeScript 6)              |
| `@nestjs/mcp`                                       | 0.0.5                                              |
| `nest-commander`                                    | 3.21.0                                             |
| `unplugin-swc` / `@swc/core`                        | 2.0.0 / 1.16.22                                    |
| `typescript` (latest)                               | 7.0.2, the Go port with no JS API (repo: `~6.0.3`) |
| `vitest` / `vite`                                   | 5.1.2 / 8.4.0                                      |
