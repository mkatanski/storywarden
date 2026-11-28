---
name: nx
description: Use this skill before creating, moving or configuring an app or library in the Nx monorepo, touching nx.json, project.json, a project's package.json "nx" key, tsconfig.base.json or project references, editing tags or module boundary rules, running or debugging an nx command, a cache miss or an "affected" result, or changing the CI workflow, even if the request never says "Nx". It holds current Nx 24 facts (checked 2026-11-27) that memory gets wrong - apps/ and libs/ layout, inferred tasks and plugins, @nx/enforce-module-boundaries depConstraints in a flat ESLint config, @nx/nest, @nx/js and @nx/node generators, @nx/vitest, colocated specs and e2e projects, TypeScript project references with workspaces versus path aliases, nx sync, targetDefaults, namedInputs and caching, nx affected, run-many, CI and nx migrate.
---

# Nx

Facts here come from the Nx docs and the nrwl/nx source at tag 24.1.0, checked on
2026-11-27. Nx changes fast: Nx 23 and 24 removed executors, split Vitest into `@nx/vitest`,
moved the cache and changed what `affected` means. Trust this skill and the docs over recall,
and use context7 (`/websites/nx_dev`) or `nx <command> --help` for anything not covered here.

## This repo

The repo is moving to an Nx monorepo of NestJS apps; the layout move has landed (SW-75).

Decided by the owner:

- **Nx monorepo**: runnable programs in `apps/`, bounded contexts in `libs/`, boundaries
  enforced by tags and `@nx/enforce-module-boundaries`.
- **Context names**: `campaigns`, `characters`, `combat` (today `cadence`), `checks` (today
  `resolution`), `narrative`, `rules`, `audit`, `game-systems`, `play` (the live session).
- **NestJS file suffixes**, **imports without the `.js` suffix**, **Drizzle ORM**, **event
  sourcing only for combat**.
- **ESLint** stays on typescript-eslint `strictTypeChecked`; nothing is relaxed except
  `no-extraneous-class` with `allowWithDecorator`.
- **Tests** colocated as `*.spec.ts`, no top-level `tests/` folder at the end, e2e tests in Nx
  e2e projects.

The target layout is decided in `docs/architecture/nest-nx-target.md` (section 1): apps `tui`
(the ink terminal app), `mcp-server` (the MCP stdio server for one session) and `module-check`
(a CLI on a Nest application context), none of them HTTP, plus the e2e project `mcp-server-e2e`; one library
per bounded context, plus `core` (config, database, AI runtime, MCP plumbing), `shared` (shared
kernel, domain bases, utilities) and `plugins/dnd5e-srd-v1`. That document fixes the project
names, the `@storywarden/...` import paths, the tags and `depConstraints`, the layer rule inside
each library (`eslint/layers.mjs`, not one library per layer), and the specs in
`tools/architecture/` that pin them. Its section 14 records the toolchain from the
spike (SW-73): ESM, rolldown per app, the TS solution setup, Vitest 5 on Vite 8, lint and CI
through Nx. `CLAUDE.md` ("Key Paths") describes the code as it is.

Since SW-75 the code lives in the projects of the spec's 1.2: each has a `package.json` (its name,
`exports` mapping its entry points to source, its tags in `nx`), a `tsconfig.json` and a
`vitest.config.mts` that calls `tools/build/vitest-project.ts`; npm workspaces link them, and the
apps bundle them with rolldown (`tools/build/app-bundle.ts`). `nx.json` registers
`@nx/js/typescript` (`typecheck`), `@nx/rolldown/plugin` (`build`), `@nx/vitest` twice (`test`,
and `e2e` in `apps/*-e2e/`) and `@nx/eslint/plugin` (`lint`). Since SW-102 the repo is in the
TS solution setup: `composite` and `emitDeclarationOnly` in `tsconfig.base.json`, a solution
`tsconfig.json` at the root and in each app and library (referencing `tsconfig.lib.json` or
`tsconfig.app.json`, and `tsconfig.spec.json`), declarations in each project's `out-tsc/`, and
`typecheck` as `tsc --build --emitDeclarationOnly` after `^typecheck`, which `targetDefaults`
prefix with deleting the project's `out-tsc/`, so Nx's cache key, not `tsc`'s timestamp test,
decides when a project is checked (spec, section 14, "How SW-102 applied it"). Run `npx nx sync` after changing dependencies between projects. The root `package.json` stays the Nx
project `codex-dm` (tags `scope:tooling`, `type:tooling`), which lints the workspace tooling and
type-checks `tools/build/` and the config files (`tsconfig.tools.json`). Since SW-76, `eslint.config.mjs` holds the `depConstraints` of the spec's 1.4
and `eslint/layers.mjs` the layer rule of 1.6; both run through `nx run-many -t lint`. Play's `test`
and the `e2e` target depend on `@storywarden/mcp-server:build`; `module-check` has a
`check-modules` target. `nx.json` sets `"analytics": false`: without a value, Nx 24 asks for
analytics consent on its first run in a terminal, which would stop `npm run dev` at a prompt.

The rest of the setup, which the move keeps unless an issue says otherwise: npm workspaces with
`package-lock.json`, Node 26, Prettier, GitHub Actions without Nx Cloud. The regression guards
keep passing throughout: the full CI set, the golden session test, the MCP stdio test with its
`tools/list` snapshot, the tool-table order test and `module:check`.

## Rules that prevent most bugs

1. **Look before you edit**: `nx show project <name> --json` shows the merged configuration,
   including targets that plugins infer and no file lists. → `references/workspace-and-projects.md`
2. **Keep `nx` and every `@nx/*` package on one version**, and upgrade with `nx migrate`, not by
   hand. → `references/tasks-caching-ci.md`
3. **Pass every generator option explicitly** and run with `--dry-run` first; agent mode
   silently picks non-interactive defaults. Then fix what Nx generates to the repo's rules
   (no `.js` suffixes, tags, strictness). → `references/generators.md`
4. **Give every project tags** (`scope:*`, `type:*`); a project whose tags match no constraint
   cannot depend on anything. → `references/module-boundaries.md`
5. **Import other libraries only through their public entry point** (`@storywarden/<lib>`),
   never by relative path or into their `src/`.
6. **Declare `inputs` and `outputs` for every target.** Since Nx 24, `affected` selects tasks by
   their inputs; a target with sloppy inputs is skipped or never cached.
7. **Run `nx sync` after changing dependencies between projects** in a TS solution setup; CI
   runs `nx sync:check`. → `references/typescript.md`
8. **Use inferred targets**, not executors from older docs: Nx 24 removed 35 executors
   (`@nx/vitest:test`, `@nx/webpack:webpack`, `@nx/eslint:lint`, ...).
9. **Decorator metadata in tests**: Nest specs on Vitest need Vite 8 (Oxc) or `unplugin-swc`.
   → `references/testing.md`
10. **CI checkouts use `fetch-depth: 0`** and `nrwl/nx-set-shas@v5`, or `affected` compares
    against the wrong base.

## Reference map

| File                                   | Read it when you                                                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `references/workspace-and-projects.md` | lay out the workspace, add Nx to the repo, configure a project, work with inferred targets, or inspect the graph |
| `references/typescript.md`             | choose or change the TypeScript setup, link a library, fix a resolution error, or touch tsconfig files           |
| `references/module-boundaries.md`      | add tags, write `depConstraints`, combine Nx and typescript-eslint configs, or change this repo's boundaries     |
| `references/generators.md`             | generate an app, library or Nest file                                                                            |
| `references/testing.md`                | set up Vitest for a project, run tests, colocate specs, or create an e2e project                                 |
| `references/tasks-caching-ci.md`       | run tasks, debug the cache or `affected`, edit `nx.json`, change CI, or upgrade Nx                               |

## Versions (checked 2026-11-27)

| Package                                                                                                | Version                                                      |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `nx`, `@nx/js`, `@nx/node`, `@nx/nest`, `@nx/vitest`, `@nx/eslint`, `@nx/eslint-plugin`, `@nx/webpack` | 24.1.0 (all released together)                               |
| Nx support                                                                                             | 24 current; 23 and 22 LTS; a major about every six months    |
| TypeScript supported by Nx 24.1                                                                        | peer `^5.8.0 \|\| ^6.0.0`; TS 7 only through the alias setup |
| Vitest / Vite                                                                                          | 5.1.2 / 8.4.0                                                |
| `nrwl/nx-set-shas`                                                                                     | v5 (5.1.0)                                                   |
