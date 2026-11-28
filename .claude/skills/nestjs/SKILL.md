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

Storywarden is an Nx monorepo of NestJS apps and bounded-context libraries. What matters while
writing Nest code here:

- **The full NestJS toolbox**: modules, DI, `@nestjs/cqrs`, aggregates, entities, value objects
  and domain events. No app serves HTTP; each runs on a standalone application context of its
  root module (`TuiModule`, `McpServerModule.forSession(args)`, `ModuleCheckModule`).
- **One Nest module per library**, with `domain/`, `application/`, `infrastructure/` and
  `presenters/mcp/` (the GM's MCP tools are its controllers). The contexts are `campaigns`,
  `characters`, `combat`, `checks`, `narrative`, `rules`, `audit`, `game-systems` and `play`
  (the live session), plus `core`, `shared` and `plugins`. Some persisted and external names keep
  older words (`cadence`, `resolution`); `docs/architecture/design.md` 3.2 lists them.
- **Singletons only.** Every provider is a singleton of its application context. A method that
  reads a campaign or a session takes it as a value (`CampaignContext`, `SessionContext`), and a
  command or query carries it.
- **CQRS in every context.** Tools dispatch commands and queries through the buses. Event
  sourcing only for combat (`CombatSession`); other aggregates store their state and publish
  domain events.
- **Drizzle ORM** on SQLite: each repository is a `Drizzle<Name>Repository` adapter of an
  abstract-class port.
- **NestJS file suffixes** (`*.module.ts`, `*.command.ts`, `*.handler.ts`, `*.tools.ts`, ...),
  **imports without the `.js` suffix**, and specs colocated as `*.spec.ts` (e2e specs in
  `apps/mcp-server-e2e/`).
- **ESLint** on typescript-eslint `strictTypeChecked`: only `@typescript-eslint/no-extraneous-class`
  gets `allowWithDecorator: true`. Nothing else is relaxed or disabled.
- **Toolchain**: ESM, rolldown with Oxc per app, legacy decorators with metadata, Vitest 5 on
  Vite 8, an own thin wrapper over the MCP SDK instead of `@nestjs/mcp`, and `node:util`
  `parseArgs` instead of `nest-commander`. → `references/toolchain.md`

The repo's own conventions win over this skill. The `storywarden-architecture` skill summarizes
them; `docs/architecture/design.md` holds them in full: the layer rule (1.6), file suffixes
(3.1), Nest modules (4) and ports (4.2), the context values (5.2), MCP tools (6), CQRS (7.7),
Drizzle repositories (8.2) and the toolchain (10). `references/ddd-feature-layout.md` uses the
repo's layout in its examples.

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
   for core infrastructure (`ConfigModule`, `DatabaseModule`), play's `ContextPortsModule`, which
   binds the ports one context owns and another implements, and the `*PortsModule.forSpec` test
   modules. Never list another module's provider in your own `providers`.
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
