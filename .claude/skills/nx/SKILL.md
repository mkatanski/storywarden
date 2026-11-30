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

Storywarden is an Nx monorepo of NestJS apps and bounded-context libraries:

- **Projects**: apps `tui` (the ink terminal app), `mcp-server` (the MCP stdio server for one
  session) and `module-check` (a CLI on a Nest application context), none of them HTTP, plus the
  e2e project `apps/mcp-server-e2e`; one library per bounded context in `libs/` (`campaigns`,
  `characters`, `combat`, `checks`, `narrative`, `rules`, `audit`, `game-systems`, `play`), plus
  `core`, `shared` and `plugins/srd5e-v1`; `tools/architecture` holds the specs that pin the
  boundaries and the guard against forbidden terms, whose `test` takes every file as an input.
  Each is named `@storywarden/<name>`. Some persisted and external names keep older
  words (`cadence`, `resolution`; `docs/architecture/design.md` 3.2).
- **Each project** has a `package.json` (its name, `exports` mapping its entry points to source,
  its tags in `nx`), a `tsconfig.json` and a `vitest.config.mts` that calls
  `tools/build/vitest-project.ts`. npm workspaces link the projects, and each app bundles them
  with rolldown (`apps/<app>/rolldown.config.ts` over `tools/build/app-bundle.ts`).
- **Plugins in `nx.json`**: `@nx/js/typescript` (`typecheck`), `@nx/rolldown/plugin` (`build`),
  `@nx/vitest` twice (`test`, and `e2e` in `apps/*-e2e/`) and `@nx/eslint/plugin` (`lint`).
  The e2e project's `e2e` depends on `@storywarden/mcp-server:build` and on
  `@storywarden/mcp-server:pack-extension`, which packs the Claude Desktop extension (`mcpb pack`)
  into `apps/mcp-server/extension/dist/`; `module-check` has a `check-modules` target; the `test`
  targets of `tui` and `module-check` depend on their own `build` (a spec starts the bundle). Every
  app's bundle targets the floor of `engines`, which `app-bundle.ts` reads, so `targetDefaults`
  make `engines` an input of every `build`, and `@oxc-project/runtime` too: the bundle's
  third-party notices quote its license files for the decorator helpers rolldown embeds, so the
  root `package.json` pins it to the version rolldown embeds. After a rolldown update that embeds
  another version, the build fails and names the command that pins it
  (`npm install --save-dev --save-exact @oxc-project/runtime@<version>`). `"analytics": false`, because without a value Nx 24
  asks for analytics consent on its first run in a terminal and `npm run dev` would stop at the
  prompt.
- **TS solution setup**: `composite` and `emitDeclarationOnly` in `tsconfig.base.json`, a
  solution `tsconfig.json` at the root and in each project (referencing `tsconfig.lib.json` or
  `tsconfig.app.json`, and `tsconfig.spec.json`), declarations in each project's git-ignored
  `out-tsc/`. `typecheck` is `tsc --build --emitDeclarationOnly` after `^typecheck`, which
  `targetDefaults` prefix with deleting the project's `out-tsc/`, so Nx's cache key, not `tsc`'s
  timestamp test, decides when a project is checked again. Run `npx nx sync` after changing
  dependencies between projects; CI runs `nx sync:check`.
- **The root `package.json`** is the Nx project `storywarden` (`scope:tooling`, `type:tooling`),
  which lints the workspace tooling, type-checks `tools/build/` and the config files
  (`tsconfig.tools.json`), and runs the specs of `tools/build/` in its `test` target, defined in
  its `package.json` (`tools/build/vitest.config.mts`).
- **Boundaries**: `eslint.config.mjs` holds the `depConstraints` and `eslint/layers.mjs`
  generates the layer rule inside each library; both run through `nx run-many -t lint`.
- **The rest**: npm workspaces with `package-lock.json`, Node 26 (`.nvmrc`) with Node 24.15 as the
  floor (`engines`, and a CI job that runs the e2e target on it), Prettier, GitHub Actions without
  Nx Cloud and without a cache step. The regression guards: the full CI set, the
  golden session, the MCP stdio spec with its `tools/list` snapshot, the tool-order spec
  (`libs/play/src/application/tool-server/tool-providers.spec.ts`) and `module:check`.

The repo's own conventions win over this skill. The `storywarden-architecture` skill summarizes
them; `docs/architecture/design.md` holds them in full: the projects (1.2), the tags and
`depConstraints` (1.4), the layer rule (1.6), the tests (9) and the toolchain (10).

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
