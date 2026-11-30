# Tests in Nx: `@nx/vitest`, colocated specs, e2e projects

Sources: nx.dev `technologies/test-tools/vitest/introduction`, `kb/migrating-from-nx-vite`,
`kb/testing-without-building-dependencies`; nrwl/nx 24.1.0 source
(`packages/vitest/src/plugins/plugin.ts`, the `@nx/vitest:configuration` generator,
`packages/node/src/generators/e2e-project/e2e-project.ts`,
`packages/nest/src/utils/assert-vitest-supported.ts`). Checked 2026-11-27.

## Contents

- `@nx/vitest` is its own package
- The inferred `test` target
- A project's `vitest.config.mts`
- Resolving other libraries in tests
- Running tests
- Decorator metadata for NestJS code
- Vitest 5 traps
- Colocated unit tests
- e2e projects

## `@nx/vitest` is its own package

- `@nx/vitest` first shipped stable in Nx 22.1. Nx 23 removed all Vitest support from
  `@nx/vite` (the `@nx/vite:test` executor, the `@nx/vite:vitest` generator, and Vitest
  inference in `@nx/vite/plugin`). Nx 24 removed the `@nx/vitest:test` executor too: tests run
  through the inferred target only.
- Install with `nx add @nx/vitest`; add Vitest to a project with
  `nx g @nx/vitest:configuration --project=<name> --testEnvironment=node`.
- Peers: `vitest ^3 || ^4 || ^5`, `vite ^5 || ^6 || ^7 || ^8`. Vitest 5 treats `vite` as a peer,
  so list `vite` in the root `package.json`.

## The inferred `test` target

```json
{
  "plugin": "@nx/vitest",
  "options": { "testTargetName": "test", "testMode": "watch" }
}
```

| Option                        | Default       | Meaning                                                                                                       |
| ----------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------- |
| `testTargetName`              | `test`        | target name                                                                                                   |
| `testMode`                    | `watch`       | `watch` runs `vitest` (which still exits in CI or with `watch: false` in the config), `run` runs `vitest run` |
| `ciTargetName`, `ciGroupName` | none          | split tests per file into atomized CI tasks                                                                   |
| `discoverTestFiles`           | `glob`        | or `vitest`                                                                                                   |
| `cwd`                         | `projectRoot` | or `workspaceRoot`                                                                                            |

A target appears for every folder with a `vitest.config.*` (or a `vite.config.*` with a `test`
block) **and** a `package.json` or `project.json`. It runs in the project root, is cached, takes
`default` and `^production` inputs plus the Vitest version and the `CI` variable, and declares
the coverage folder as its output.

## A project's `vitest.config.mts`

What the generator writes for a Node library (TS solution setup):

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/libs/combat',
  test: {
    name: 'combat',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: { reportsDirectory: './test-output/vitest/coverage', provider: 'v8' as const }
  }
}));
```

- Coverage goes to `<project>/test-output/vitest/coverage` in a TS solution setup and to
  `coverage/<projectRoot>` in a legacy one; keep both out of git.
- For Vitest 4 and later the generator writes a root `vitest.config.mts` with
  `test.projects` globbing every project config, so `npx vitest` at the root runs everything.
  Vitest 3 used `vitest.workspace.mts` instead.

## Resolving other libraries in tests

- **TS solution setup**: nothing to configure; imports resolve through the workspace
  symlinks in `node_modules`. To test against a **buildable** dependency's source instead of its
  `dist`, add `resolve: { conditions: ['@storywarden/source'] }` to the Vitest config.
- **Legacy path aliases**: Vite 8 has `resolve: { tsconfigPaths: true }`; older Vite needs
  `vite-tsconfig-paths`. `nxViteTsPaths()` from `@nx/vite` belongs to configs written before
  Nx 24; drop it when migrating.

## Running tests

```bash
nx test @storywarden/combat                      # one project
nx test @storywarden/combat -- encounter.spec.ts # one file (args after -- go to Vitest)
nx run-many -t test                              # all projects
nx affected -t test                              # only what a change affects
nx test @storywarden/combat --skip-nx-cache      # bypass the cache
```

## Decorator metadata for NestJS code

Nest injects constructor dependencies by the `design:paramtypes` metadata, which only some
transforms emit:

- Vite 8's Oxc transform emits it when the spec tsconfig sets `experimentalDecorators` and
  `emitDecoratorMetadata`, and agrees with SWC on every case the spike tried: a class imported
  as a value gives the class; `import type`, aliases, unions and interfaces give `Object`, as
  with SWC. `@nx/nest` generators refuse Vitest with Vite below 8 for this reason.
- Vite 7 and older use esbuild, which drops it; specs then build classes with `undefined`
  dependencies.
- `unplugin-swc` in the Vitest config replaces the transform with SWC on any Vite version
  (the Nest docs' recipe; see the `nestjs` skill's `references/testing.md`).

The repo uses Vitest 5 on Vite 8 with the Oxc transform and no plugin (`docs/architecture/design.md`, section 10), so
the tests compile decorators exactly as the rolldown bundles do. `unplugin-swc` is the fallback.

## Vitest 5 traps

- `poolOptions.forks.maxForks` is the top-level `maxWorkers`.
- Vitest 4 and later call a mock implementation with `new` when the code does, so an arrow
  function implementation throws "is not a constructor": write `function () { return {...}; }`.
- Nx forces colours in the tasks it runs (`FORCE_COLOR`). Tests that compare plain terminal
  text need `test.env: { FORCE_COLOR: '0' }` in the Vitest config.

## Colocated unit tests

Specs live next to the code inside `src/` (`encounter.ts` → `encounter.spec.ts`). The default
`include` above already picks them up, the `production` named input excludes them (so editing
a spec does not invalidate build caches), and `tsconfig.lib.json` excludes them from the
library build. The repo has no top-level `tests/` folder.

Shared test helpers belong to a library (a `testing/` folder exposed as a separate `exports`
entry, or a dedicated `type:testing` library that only specs may import), never to an app.

## e2e projects

The Nx convention: one e2e project per app, next to it.

- Root `apps/<app>-e2e`, name `<app>-e2e` (or the import path in a TS solution setup).
- `implicitDependencies: ["<app>"]`, because the e2e code does not import the app.
- The target is `e2e`, not `test`. The Jest variant generated with Nest apps runs
  `jest --passWithNoTests` and depends on `<app>:build` and the continuous `<app>:serve`
  (which signals readiness). `@nx/nest:app --e2eTestRunner` offers only `jest` or `none`;
  `@nx/node:app` also offers `vitest`, which `@nx/vitest` then infers.
- The boundary rule forbids importing an e2e project or an app from anywhere.

The generated e2e setup targets an HTTP server. This repo's one e2e project,
`apps/mcp-server-e2e`, spawns the built MCP server and talks stdio: the golden session, the MCP
stdio spec with its `tools/list` snapshot, the shutdown spec, the default paths spec, a turn
on a database the pre-Drizzle runner migrated and the packed Claude Desktop extension. Expect to
replace a generated target's command and dependencies; its `e2e` target depends on
`@storywarden/mcp-server:build` and `@storywarden/mcp-server:pack-extension`.
