# Adding a library or an app

The checklist for a new bounded-context library, a new app, or a new dependency between
projects. Read it before you create a project or add an edge to the graph. The design is
sections 1.2, 1.4 and 5.7 of `docs/architecture/design.md`; the Nx facts (generators, project
references, inferred targets) are in the `nx` skill.

## Contents

- Before you start
- A new context library
- A new app
- A new dependency edge
- Docs to update

## Before you start

- A new library is a new bounded context: its own state, rules and language. A feature that
  changes an existing context's state belongs in that context; a flow across contexts belongs
  in play's commands and queries.
- Decide where it sits in the chain
  `audit ← rules ← characters ← {combat, checks, campaigns} ← narrative ← game-systems ← play`.
  It may import only libraries before it. If something earlier must call it, that library owns a
  port and play binds it (`modules-and-ports.md`).
- Copy a sibling's files rather than running a generator blind: the repo's conventions (entry
  points in `exports`, tags in `package.json`, `vitest.config.mts` from `tools/build/`) differ from
  generator defaults.

## A new context library

1. **Project files**, like a sibling (for example `libs/rules/`):
   - `package.json`: `"name": "@storywarden/<name>"`, `exports` for `.` and `./testing` (each
     pointing at its `index.ts`), and `nx.tags` with one `scope:<name>` and `type:feature`.
   - `tsconfig.json` referencing `tsconfig.lib.json` (the code and `testing/`) and
     `tsconfig.spec.json` (the specs).
   - `vitest.config.mts` built with `tools/build/vitest-project.ts`.
   - Run `npm install` so the workspace link exists, then `npx nx sync` for the project
     references, and check `npx nx show projects`.
2. **Boundaries**: add `scope:<name>` to `depConstraints` in `eslint.config.mjs`, as a source
   with what it may import and in the lists of the libraries that may import it; keep the graph
   acyclic. `tools/architecture/src/module-boundaries.spec.ts` reads the configuration: it fails
   when a project's tags meet no constraint, a constraint names an unknown tag, or the scopes
   form a cycle. `eslint/layers.mjs` reads the entry points from the `package.json` files, so it
   needs no change for an ordinary library.
3. **Layers**: create `src/domain/`, `src/application/` (`commands/`, `queries/`, `ports/`),
   `src/infrastructure/` (`persistence/`), `src/presenters/mcp/` if it has tools, and
   `src/testing/` with `index.ts`.
4. **Persistence**: its tables go in `libs/core/src/database/schema/<name>.schema.ts`, exported
   from `@storywarden/core/database` (`libs/core/src/database/index.ts`), with a generated and
   reviewed migration (`persistence.md`). Each
   repository port in `application/ports/`, each `Drizzle<Name>Repository` in
   `infrastructure/persistence/`.
5. **Ports to other contexts**: if it reads the pinned module, add
   `application/ports/<name>-system-source.port.ts` (`abstract get(pin)`), a
   `Registry<Name>SystemSource` in game-systems' `infrastructure/system-sources/`, and the
   binding in play's `ContextPortsModule`. Any other port a later library implements is bound
   there too.
6. **Module**: `src/<name>.module.ts` binds each port with `useClass`, lists the handlers and tool
   classes, imports only the context modules its providers inject, and exports only what other
   modules inject. Then `src/<name>.module.spec.ts` with a consumer that injects every export
   (`modules-and-ports.md`, "The module spec"), and a `*PortsModule.forSpec` in `testing/` for
   the ports another library implements.
7. **Public API**: `src/index.ts` re-exports the module, ports, commands and queries other
   projects dispatch, types, and tool classes; `src/testing/index.ts` the adapters and spec
   helpers, including an `open<Name>()` fixture with the handlers on real buses (`testing.md`).
8. **Root module**: add the module to `PlayModule`'s `imports` and extend
   `libs/play/src/play.module.spec.ts`.
9. **Tools**: add each tool class to `TOOL_PROVIDERS` at its place and follow
   `mcp-tools.md`, "Adding a tool".

## A new app

1. `apps/<app>/` with `package.json` (`"name": "@storywarden/<app>"`, no `exports`, tags
   `scope:<app>` and `type:app`), `tsconfig.json` with `tsconfig.app.json` and
   `tsconfig.spec.json`, `vitest.config.mts`, and `rolldown.config.ts` built with
   `tools/build/app-bundle.ts`.
2. A root module next to `src/main.ts`, `<app>.module.ts`, that imports what the app runs
   (`PlayModule.forRoot(...)` for the runtime), and a spec that creates its application context.
3. `main.ts` resolves the paths the app needs from its own location (never `process.cwd()`):
   the system modules with `bundledSystemsRoot(import.meta.url)` and the data directory with
   `resolveDataDir` or `resolveDatabaseFile` from `@storywarden/core/config` (or play's
   `machine` option), so every app opens the same database. It creates the context, and closes it on exit and on the signals it should honour
   (`enableShutdownHooks`).
4. A constraint for `scope:<app>` in `eslint.config.mjs` that lists only what the app needs (the
   TUI imports play and shared, module-check game-systems and the kernels, the MCP server any
   feature library; no app imports another app), then `npm install` and `npx nx sync`.
5. Its test helpers go in `apps/<app>/src/testing/`; an app has no entry points. End-to-end specs
   that drive a built bundle get their own `apps/<app>-e2e/` project with `type:e2e`.

## A new dependency edge

A new edge between existing projects is one tag in one constraint in `eslint.config.mjs`, then
`npx nx sync` (CI runs `nx sync:check`). Only add it if the graph stays acyclic; if it would
close a cycle, the consumer owns a port instead; `module-boundaries.spec.ts` reports a cycle.

## Docs to update

In the same change:

- `CLAUDE.md`: the "Key paths" line for the project.
- This skill: `context-map.md` (and `change-impact.md` with the specs that guard it).
- `docs/architecture/design.md`: sections 1.2, 1.4 and 2.1 for a library; section 6 for tools.
- `docs/current-state.md` if the project changes what the platform can do.
