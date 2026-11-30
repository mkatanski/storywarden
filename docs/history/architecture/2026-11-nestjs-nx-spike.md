# NestJS and Nx toolchain spike (November 2026)

> **Historical record.** This report was written on 2026-11-27, before the code moved to Nx and
> NestJS, and is kept unchanged as the record of why the toolchain is what it is. Paths, versions
> and plans in it are as they were then. The toolchain as it is now is in section 10 of
> [`docs/architecture/design.md`](../../architecture/design.md); how the move went is in
> [`2026-11-nestjs-nx-migration.md`](2026-11-nestjs-nx-migration.md).

This report answers the toolchain questions of SW-73 before phase 1 of the move to an Nx monorepo of NestJS apps. Each finding says what was tried, what worked, the numbers, and the configuration to use. The report ends with one recommended configuration and the risks that remain.

The prototypes ran on copies of `main` at `bbce92d` (and the parallel-test check on `dc0af62`) and are not part of the repo.

**Machine.** Apple M4 Pro (14 cores), 48 GB, macOS 27.2, Node 26.13.0, npm 11.20, SQLite 3.54.1 through better-sqlite3 13.2.0. Other work ran on the machine during some measurements; where that matters, the numbers are the minimum or median of many runs and say so.

**Versions checked on 2026-11-27.**

| Package                                         | Version                                                       |
| ----------------------------------------------- | ------------------------------------------------------------- |
| `nx` and every `@nx/*` plugin                   | 24.1.0                                                        |
| `@nestjs/core`, `@nestjs/common`                | 12.6.3                                                        |
| `@nestjs/mcp`                                   | 0.0.5                                                         |
| `@modelcontextprotocol/server` (MCP SDK v2)     | 2.4.0 (SDK v1 `@modelcontextprotocol/sdk` 1.32.2 is current)  |
| `nest-commander`                                | 3.21.0                                                        |
| `rolldown`                                      | 1.3.4                                                         |
| `@rspack/core`                                  | 2.3.4                                                         |
| `@swc/core` / `unplugin-swc`                    | 1.16.22 / 2.0.0                                               |
| `vitest` / `vite`                               | 5.1.2 / 8.4.0 (the repo is on Vitest 3.2 and Vite 7.3)        |
| `typescript`                                    | 7.0.2 is `latest`; 6.0.3 is what Nx 24.1 generates; repo: 5.9 |
| `drizzle-orm` / `drizzle-kit`                   | 0.45.4 / 0.31.11 on `latest`; 1.0.0-rc.6 for both on `rc`     |
| `@nestjs/drizzle`                               | 0.0.2                                                         |
| `nestjs-cls` / `@nestjs-cls/transactional`      | 7.0.2 / 4.0.2                                                 |
| `@nestjs-cls/transactional-adapter-drizzle-orm` | 2.0.2                                                         |

## Answers at a glance

| #   | Question                  | Answer                                                                                                                                                                                                                                                                                               |
| --- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Build per app             | Bundle each app with rolldown to ESM. Oxc emits the decorator metadata from the tsconfig. better-sqlite3 always stays external; `mcp-server` also bundles its other dependencies to start fast.                                                                                                      |
| 2   | Imports without `.js`     | `module: "preserve"` (bundler resolution). Type checking, the bundles and the tests resolve extensionless imports, and today's `.js` imports keep compiling.                                                                                                                                         |
| 3   | Tests                     | Vitest 5 on Vite 8 through `@nx/vitest`, with Oxc (no plugin; `unplugin-swc` works too). The suite passes. Vitest 5 plus file parallelism cuts it from 87 s to 28 s on 2 workers (Vitest 3 on 2 workers: 36.6 s) and about 11 s on 6, once one flaky TUI test is fixed. A Nest context costs 1.4 ms. |
| 4   | Dev loop                  | `npm run dev` builds through Nx, then runs the bundle with `node`, so ink owns the terminal. `nx run … --tui=false` also works; Nx's terminal UI must be off. `module:check` becomes an Nx target.                                                                                                   |
| 5   | MCP child process         | `node <workspace>/apps/mcp-server/dist/main.js`, no loader. Today's server, bundled, answers `tools/list` in 214 ms against 815 ms; Nest should add about 40 ms. Own thin wrapper over the MCP SDK, not `@nestjs/mcp`.                                                                               |
| 6   | Decorators                | Confirmed: TC39 and legacy decorators cannot share one TypeScript project. A legacy `@Tool` keeps the same API and all five type-level checks.                                                                                                                                                       |
| 7   | Drizzle on better-sqlite3 | Synchronous transactions and savepoints work. `@nestjs-cls/transactional` does not work with a synchronous driver: use an own `TransactionRunner`. drizzle-kit 1.0 `pull` is close; FTS5 and `DEFERRABLE` stay hand-written SQL.                                                                     |
| 8   | ESLint                    | `nx.configs['flat/base']` plus `strictTypeChecked` with `projectService` works on project references. A small local rule catches `import type` of injected classes. Run lint through Nx.                                                                                                             |
| 9   | CI                        | `nx affected` on pull requests, `nx run-many` on `main`, Nx's local cache through `actions/cache`. A clean run should drop from about 3 minutes to about 2.                                                                                                                                          |

## 1. Build per app

### Constraints, verified

- **ink cannot be loaded from CommonJS.** `require('ink')` fails on Node 26.13 with `ERR_REQUIRE_ASYNC_MODULE` ("require() cannot be used on an ESM graph with top-level await"). The app output must be ESM. The libraries are shared by all three apps, so all code is ESM.
- **esbuild and tsx emit no decorator metadata.** A bundle built by esbuild leaves `Reflect.getMetadata('design:paramtypes', …)` undefined, so Nest cannot inject by type.
- **better-sqlite3 ships prebuilt binaries** (`prebuilds/darwin-arm64.node`, `linux-x64.node`, …). npm 11 skips its install script by default (`allowScripts`), and it still loads. It must stay out of any bundle.

### What the Nx generators offer

| Generator and option                                       | What it produces                                                                                                                                                 | Usable here                                                         |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `@nx/nest:application`                                     | webpack through `NxAppWebpackPlugin({ target: 'node', compiler: 'tsc' })`, no `"type": "module"`, so a CommonJS bundle                                           | No: CommonJS cannot load ink                                        |
| the same with `compiler: 'swc'`                            | swc-loader with `legacyDecorator` and `decoratorMetadata`, still CommonJS (`libraryTarget: 'commonjs-module'`, node externals as `require`), no `keepClassNames` | Only after overriding the output, the externals and the class names |
| `@nx/node:application --framework nest --bundler rolldown` | the generator ignores `--bundler` and writes the same webpack app                                                                                                | No                                                                  |
| `@nx/node:application --bundler rolldown` (no framework)   | `rolldown.config.ts`: ESM, `tsconfig: 'tsconfig.app.json'`, every `dependencies` entry external, workspace libraries bundled from source                         | Yes, with `keepNames` added                                         |
| `@nx/node:application --bundler esbuild`                   | esbuild, ESM                                                                                                                                                     | No: no decorator metadata                                           |
| `@nx/js:library --bundler swc`                             | a buildable library compiled file by file by `@nx/js:swc`; `.swcrc` with `legacyDecorator`, `decoratorMetadata`, `keepClassNames`; `exports` point at `dist/`    | Only if every library is buildable (see below)                      |

### What was built and run

Every candidate built the three real apps (`tui`, `mcp-server`, `module-check`) of a copy of the repo, with the legacy `@Tool` from section 6, extensionless relative imports from section 2, and a Nest probe: an application context that injects an abstract-class port and a class from another folder by type, imports ink, runs today's migrations on better-sqlite3, and prints the class names.

| Build                                          | Time for 4 entries | Metadata and DI | ink | better-sqlite3 | Class names      | Notes                                                                                                                                                                                                                                   |
| ---------------------------------------------- | ------------------ | --------------- | --- | -------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| rolldown 1.3.4, Oxc transform, ESM             | 49 to 63 ms        | yes             | yes | external       | `keepNames`      | Reads the decorator options from the tsconfig. Keeps `import.meta.url` as the runtime URL. The Oxc helpers (`@oxc-project/runtime`) must be bundled, not external.                                                                      |
| Rspack 2.3.4, `builtin:swc-loader`, ESM output | 44 ms              | yes             | yes | external       | `keepClassNames` | Treats `new URL('./migrations/', import.meta.url)` as an asset and fails until `parser.javascript.url` is off. Replaces `import.meta.url` with the source file's URL, which hides relocation bugs and broke the `main.ts` entry checks. |
| SWC CLI, one file per source file, ESM         | 250 to 290 ms      | yes             | yes | external       | `keepClassNames` | Needs `module.resolveFully: true` to add `.js` to extensionless imports (it does: `./server` becomes `./server.js`). In the Nx layout every library would have to be buildable, because Node cannot run a library's `src/index.ts`.     |
| `tsc` emit                                     | not measured       | yes             | yes | external       | yes              | With bundler resolution it emits `./server` unchanged, which Node's ESM loader cannot find. Only works with `.js` suffixes.                                                                                                             |
| esbuild                                        | not measured       | **no**          | yes | external       | `keepNames`      | Rejected.                                                                                                                                                                                                                               |

The rolldown and SWC builds of the TUI render their first frame on a 120×40 pseudo-terminal in about 0.45 to 0.75 s, against about 1.0 s for today's `tsx` start. `module-check` from the SWC build prints `OK dnd5e-basic@1.0.0, example-fantasy@0.2.0, reference-adventure@0.1.0`, as today.

### What each compiler emits as metadata

The same constructor, compiled four ways (`design:paramtypes` read back at run time):

| Parameter type                           | `tsc`      | SWC             | Oxc (rolldown, Vite 8) | esbuild |
| ---------------------------------------- | ---------- | --------------- | ---------------------- | ------- |
| a class imported as a value              | the class  | the class       | the class              | nothing |
| a class imported with `import type`      | `Function` | `Object`        | `Object`               | nothing |
| a type alias of a class                  | `Object`   | `Object`        | `Object`               | nothing |
| `WrapperType<Class>` (Nest's SWC recipe) | `Object`   | `Object`        | `Object`               | nothing |
| `Class \| undefined`                     | `Object`   | `Object`        | `Object`               | nothing |
| a generic class, `Repo<string>`          | `Repo`     | `Repo`          | `Repo`                 | nothing |
| an interface                             | `Object`   | `Object`        | `Object`               | nothing |
| a string enum                            | `String`   | the enum object | the enum object        | nothing |

SWC and Oxc agree on every case. For Nest the rule is the same with every compiler: inject a class that is imported as a value, and use `@Inject(token)` for anything else.

### Resources found through `import.meta.url`

Three places locate files relative to their own source file, which no longer holds once the code is bundled into `apps/<app>/dist/`:

- `DEFAULT_SYSTEMS_ROOT` (`src/domains/game-system/module-root.ts`): `../../../systems/`;
- the migrations folder (`src/infra/db/database.ts`): `./migrations/`;
- the MCP server entry (`src/use-cases/tool-server/launch.ts`): `../../apps/mcp-server/main.ts`.

Phase 1 must give each a location that survives bundling: copy the migrations folder next to the bundle as an asset (Drizzle's migrator in phase 3 reads a folder at run time, so embedding them would not last), resolve the systems root from the workspace or from configuration, and let the TUI app tell the session where the built MCP server is (section 5).

### Recommendation

Bundle each app with rolldown:

```ts
// apps/<app>/rolldown.config.ts
import { defineConfig } from 'rolldown';
import packageJson from './package.json' with { type: 'json' };

const external = Object.keys(packageJson.dependencies ?? {});

export default defineConfig({
  input: 'src/main.ts', // main.tsx for the TUI
  platform: 'node',
  // Oxc reads experimentalDecorators and emitDecoratorMetadata from here.
  tsconfig: 'tsconfig.app.json',
  // Third-party packages stay imports; better-sqlite3 is a native addon and is never bundled.
  // Workspace libraries are not listed in dependencies as versions to install, so they are bundled
  // from source.
  external: (id) => external.some((dep) => id === dep || id.startsWith(`${dep}/`)),
  output: {
    dir: 'dist',
    format: 'esm',
    sourcemap: true,
    cleanDir: true,
    // CQRS finds `on<EventName>` handlers by class name.
    keepNames: true
  }
});
```

Libraries are not buildable: each app bundle compiles the libraries it imports from source. The apps' `package.json` files list the third-party packages they import, which keeps the external list honest (`@nx/dependency-checks` can enforce it).

`mcp-server` is the exception to "dependencies stay external", because Codex starts it for every GM thread. Its config bundles every dependency except better-sqlite3 (a native addon), `@openai/codex-sdk` (it locates its own binary) and the optional Nest packages that `@nestjs/core` loads only when an app uses them (`@nestjs/microservices`, `@nestjs/websockets`, `@nestjs/platform-express`, `class-validator`, `class-transformer`). Measured with today's server in one pass: 214 ms with dependencies bundled against 241 ms external (238 ms in the main table, an earlier pass). With Nest the gap should grow to about 120 ms: Nest's packages cost about 160 ms when their 530 files load one by one, and about 40 ms bundled (section 5). rolldown bundled Nest, rxjs, MCP SDK v2 and Zod this way without errors, and the bundled thin wrapper served its 57 tools.

Why rolldown over the other working builds:

- It is what Nx 24.1 generates for an ESM Node app (`@nx/node:application --bundler rolldown`), with a `build` target inferred by `@nx/rolldown/plugin`; only `keepNames` and the two decorator options in the tsconfig are added.
- Vitest 5 runs on Vite 8, which uses the same Oxc transform with the same tsconfig options. Tests and builds then compile decorators the same way (section 3).
- It keeps run-time `import.meta.url`, so a wrong resource path fails at once instead of silently reading the source tree.
- It needs no overrides to produce ESM.

Rspack with `builtin:swc-loader` is the fallback if Oxc's decorator support ever falls short; it is proven to work with `experiments.outputModule`, `parser.javascript.url: false` and the externals above.

## 2. Imports without `.js`

### What was done

A script removed the `.js` suffix from every relative import in `src/` and `tests/`: 1217 specifiers in 399 of 585 files. The `#` alias imports kept their `.js`, so the tree mixed both styles. The tsconfig switched to `"module": "preserve"`, which implies `"moduleResolution": "bundler"`.

### Results

| Check                                        | Result                                                                                                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tsc --noEmit`, TypeScript 5.9 and 6.0.3     | passes, with `experimentalDecorators`, `emitDecoratorMetadata`, `isolatedModules` and `verbatimModuleSyntax` (6 to 7 s)                                        |
| `tsc --noEmit`, TypeScript 7.0.2 (Go)        | passes in 1.1 s                                                                                                                                                |
| the same extensionless tree under `nodenext` | 1217 errors TS2835 ("Relative import paths need explicit file extensions"): bundler resolution is required                                                     |
| today's tree, with `.js`, under `preserve`   | passes unchanged, so phase 1 can switch the resolution first and drop the suffixes later                                                                       |
| rolldown and Rspack bundles                  | resolve extensionless relative imports and `#` aliases with `.js`                                                                                              |
| SWC one file per source file                 | needs `module.resolveFully: true`; plain output keeps `./server`, which Node cannot load                                                                       |
| Vitest 3 with `unplugin-swc`                 | every test passes except the two that the prototype itself breaks: the layout test (a probe app folder) and the launch from outside the repository (section 5) |
| ESLint (today's config, typed linting)       | no findings on `src/` and `tests/`, 22 s                                                                                                                       |

`module: "preserve"` also allows `import x = require()` and keeps whatever module syntax is written, which is right for code that only a bundler and the type checker see. TypeScript 6 deprecates `moduleResolution: "node10"`, not `bundler`.

### Recommendation

Use `"module": "preserve"` in `tsconfig.base.json`. Never emit JavaScript with `tsc`: `tsc` only type-checks (`noEmit`, or `emitDeclarationOnly` for project references), rolldown builds the apps, and Vite runs the tests. Because `tsc` never emits, it does not matter whether TypeScript 7 emits decorator metadata like 5.x and 6.x.

Use TypeScript 6.0 as `typescript`: Nx 24.1 generates `~6.0.3`, and typescript-eslint and `@nx/js/typescript` need its JavaScript API, which 7.0 does not have. TypeScript 7 type-checks this code six times faster; its `tsc` can be added later as `@typescript/native` for the `typecheck` targets, as the `nx` skill describes.

## 3. Tests

### What was run

The full suite (178 files, 1387 tests) ran on copies of the repo with the legacy `@Tool` and both decorator options on, in four setups:

- Vitest 3.2 (today's version) with `unplugin-swc` 2.0, which replaces esbuild with SWC and takes the decorator options from the tsconfig;
- Vitest 5.1 on Vite 8.4 with its built-in Oxc transform and no plugin, which is what Nx's Nest generators expect;
- Vitest 5.1 with `unplugin-swc`;
- Vitest 5.1 through the `test` target that `@nx/vitest` infers (`vitest run`, cached, inputs `default`, `^default`, the Vitest version and the `CI` variable).

Every setup passes every test except "serves tools when launched from a working directory outside the repository", which fails because tsx cannot find the tsconfig (section 5). A launch from the built bundle should not depend on the working directory, so the build should remove that failure; that is reasoned, not tested. Under `nx test`, five TUI tests also fail until colors are turned off (below).

### What moving to Vitest 5 and Nx changes

- `poolOptions.forks.maxForks` becomes the top-level `maxWorkers`.
- Vitest 4 and later call a mock implementation with `new` when the code does. `vi.fn().mockImplementation(() => ({ … }))` then throws "is not a constructor". Four tests in `tests/apps/mcp-server/server.test.ts` mock `McpServer` and `StdioServerTransport` that way; a `function () { return { … }; }` implementation fixes them.
- **Nx forces colors in tasks** (`FORCE_COLOR`). Under `nx test`, five TUI tests that compare plain text fail (two in `app.test.tsx`, two in `input-box.test.tsx`, one in `markdown-render.test.ts`); `FORCE_COLOR=1 vitest run` reproduces it without Nx. Set `test.env: { FORCE_COLOR: '0' }` in the Vitest config.

### Suite time

Wall time of `vitest run`, one run per cell unless noted. Sequential means `--no-file-parallelism`, as `npm test` runs today; workers means file parallelism with that many forks.

| Setup                                                  | sequential                        | 2 workers       | 6 workers               |
| ------------------------------------------------------ | --------------------------------- | --------------- | ----------------------- |
| today: Vitest 3.2, esbuild, TC39 `@Tool`               | 87.0 s                            | 36.6 s          | 17.4 s                  |
| Vitest 3.2, `unplugin-swc`                             | 82.5 s                            |                 |                         |
| Vitest 5.1, Oxc                                        | 70.5 s (3 runs: 63.2, 70.5, 70.6) | 28.0 s (2 runs) | 10.8 s                  |
| Vitest 5.1, `unplugin-swc`                             | 59.0 s (3 runs: 56.3, 59.0, 66.7) | 28.4 s          | 11.0 s                  |
| Vitest 5.1, Oxc, through `nx test` (cache skipped)     | 62.6 s                            |                 |                         |
| `main` at `dc0af62` (after SW-41), Vitest 3.2, esbuild |                                   |                 | 13.5 to 16.4 s (6 runs) |

- **The transform barely matters.** Most of the time goes into the tests themselves (child processes, SQLite, module loading), not into compiling: Vitest reports 2 to 5% for transforms in every setup. Sequentially SWC was faster than Oxc in all three pairs; with workers the two are equal.
- **Vitest 5 is faster than Vitest 3** on the same tests, sequentially and in parallel.
- **`--no-file-parallelism` is the biggest cost**, and it hid two problems:
  - Tests built temporary system modules inside the repo's `systems/` folder while other tests listed that folder. On `bbce92d`, a 6-worker run failed in `storywarden.test.ts` with a half-copied module (`ENOENT … systems/advancement-derived-…/compendium/recipes.yaml`). SW-41 (`dbcbc41`) moved those modules out of the repo.
  - On `dc0af62`, 1 of 6 runs with 6 workers failed in `tests/apps/tui/app.test.tsx` ("Ctrl+C › forgets the first press once the GM answers"): the TUI tests wait for a frame with one `setImmediate` tick, which is not always enough under load. SW-100 tracks the fix (wait for the frame).

  With Nx each library runs its own Vitest and Nx runs several projects at once, so test files run in parallel anyway. SW-100 must land before the tests move.

- **Nx itself costs about a second per command** with the daemon off, as in CI (`nx show projects`: 0.9 s warm, 2.5 s cold).

### Cost of a Nest application context

A module tree about the size of the target (13 modules, 96 services that inject each other and a port, 57 tool providers), created and closed 300 times after 20 warm-ups:

| Operation                                                  | min     | median  | p90     |
| ---------------------------------------------------------- | ------- | ------- | ------- |
| `NestFactory.createApplicationContext()` and `close()`     | 1.24 ms | 1.39 ms | 1.97 ms |
| `Test.createTestingModule().compile()` and `close()`       | 1.26 ms | 1.39 ms | 1.93 ms |
| the same with one provider overridden (`overrideProvider`) | 1.22 ms | 1.34 ms | 1.86 ms |

The suite builds sessions or app scopes in about 85 places (`createLiveSession` 75 times in 12 files, `AppScope.open` 10 times); a thousand contexts would add about 1.4 s. Nest's real cost is importing its packages, about 160 ms (section 5), paid once per test worker, not per test.

### Recommendation

- Vitest 5 on Vite 8, through `@nx/vitest`'s inferred target, one `vitest.config.mts` per project.
- Compile with Vite 8's Oxc transform, which reads the decorator options from the spec tsconfig: the same transform and options as the rolldown build, and no plugin. `unplugin-swc` is a drop-in fallback: equal with workers, and faster sequentially.
- `test.env.FORCE_COLOR = '0'` in every Vitest config, and no `--no-file-parallelism`.

## 4. Dev loop

### What changes

Today `npm run dev` and `npm run module:check` run TypeScript through tsx. tsx cannot run Nest code (no decorator metadata), and Node's own type stripping cannot either: `node src/main.ts` fails with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` ("TypeScript parameter property is not supported in strip-only mode"), and decorators are not erasable syntax. That rules out the `serve` target that `@nx/js/node` infers for a Node app from the `// @nx-target-name: serve` header in `src/main.ts` (`node --watch src/main.ts`); `@nx/rolldown/plugin` itself infers only `build`. Every app runs from its bundle.

### The TUI on a real terminal

The TUI bundle was started through each runner on a 120×40 pseudo-terminal, with the agent variables (`CLAUDECODE`, `AI_AGENT`) removed so that Nx behaves as in a person's terminal. Each run checked the first frame, whether typed characters reach ink's input box, and whether Ctrl+C ends the process.

| Runner                                   | First frame | Keys reach ink | Ctrl+C exits |
| ---------------------------------------- | ----------- | -------------- | ------------ |
| `node apps/tui/dist/main.js`             | 0.45 s      | yes            | yes          |
| `npm run <script>` that runs `node …`    | 0.59 s      | yes            | yes          |
| `nx run tui:serve --tui=false`           | 0.84 s      | yes            | yes          |
| `nx run tui:serve` (Nx's terminal UI on) | 1.86 s      | **no**         | ends Nx      |

With its terminal UI on (the default in an interactive terminal), Nx runs the task in a pane marked "NON-INTERACTIVE, i to toggle": keys go to Nx until the pane is focused. When Nx detects an agent it uses its summary output and gives the task no terminal at all, so the TUI prints "codex-dm TUI requires a TTY".

The build step adds little: rolldown bundles the TUI in about 55 ms, plus about a second of Nx overhead.

### `module:check`

The `module-check` app gets a `check-modules` target that depends on the app's `build` and takes `systems/` as an input (section 9). `npm run module:check` stays as the entry point people know and runs that target. From the SWC build, the checker printed the same result as today (`OK dnd5e-basic@1.0.0, example-fantasy@0.2.0, reference-adventure@0.1.0`); from a bundle it needs the systems root fix from section 1.

### Recommendation

- `npm run dev`: `nx run tui:build --tui=false && node apps/tui/dist/main.js`. Nx builds the TUI and, through `implicitDependencies`, the MCP server; then `node` runs the bundle as a direct child of npm, so ink owns the terminal. `nx run tui:serve --tui=false` is the Nx-only equivalent.
- Replace the inferred `serve` of each app with one that depends on `build` and runs the bundle. A watch mode (`rolldown --watch` plus `node --watch dist/main.js`) suits the MCP server and module-check; for the TUI a restart on every save is more disruptive than useful.
- `npm run module:check`: `nx run module-check:check-modules`.

## 5. MCP child process

### Launch once there is a build

Codex runs `process.execPath` with the absolute path of the built entry, `<workspace>/apps/mcp-server/dist/main.js`, and the same arguments as today, without `--import`. `parseMcpServerArgs` and its tests lose the leading `--import <loader> <entry>`.

The play library cannot compute that path from its own `import.meta.url` once it is bundled into the TUI. The TUI app, which owns the composition, resolves it relative to its own bundle and provides it to the session through an injection token. The TUI project declares `implicitDependencies: ["mcp-server"]` and its `build` and `serve` targets depend on `^build`, so the MCP server is always built first.

Tests that spawn the real MCP server need the bundle too: the stdio test (`tests/apps/mcp-server/server-stdio.test.ts`, through `tests/support/mcp-stdio.ts`), the golden session (`tests/e2e/golden-session.test.ts`, with `tests/support/scripted-codex.ts`) and `tests/use-cases/tool-server/mcp-server-process.test.ts`. Their projects' `test` targets depend on `mcp-server:build`. This spike measured the bundle's startup but did not run those tests against it; SW-74 must prove them against the bundle.

Today the launch already depends on the working directory: with legacy decorators, `node --import tsx …/main.ts` started outside the repository cannot find `tsconfig.json`, compiles `@Tool` as a TC39 decorator and crashes (`TypeError: Cannot read properties of undefined (reading 'value')`); the TUI under the same condition fails with `React is not defined`. The MCP stdio test "serves tools when launched from a working directory outside the repository" catches it. A built entry has no such dependency. On Node 26, tsx also prints `DEP0205 module.register() is deprecated` on every start.

### Startup to the first `tools/list` response

The harness spawns the process, sends Codex 0.172's exact opening (`initialize` with protocol `2025-06-18`, `notifications/initialized`, `tools/list`) and stops the clock on the `tools/list` result. Each row is 20 runs after 2 warm-ups, measured in one pass; the machine had a load average of about 5 from unrelated work. "Real" rows serve the 57 tools of a real session on a migrated campaign database; the Nest rows are minimal servers with 57 trivial tools on 8 providers, which isolate Nest's own cost.

| Process                                                                                     | min    | median | p90    |
| ------------------------------------------------------------------------------------------- | ------ | ------ | ------ |
| `node -e 0` (spawn to exit, the floor)                                                      | 22 ms  | 24 ms  | 25 ms  |
| real, today, as Codex launches it: `node --import tsx …/main.ts`                            | 669 ms | 815 ms | 896 ms |
| real, today's code compiled by `tsc`, one file per source file                              | 381 ms | 401 ms | 459 ms |
| real, legacy `@Tool`, SWC one file per source file                                          | 365 ms | 390 ms | 477 ms |
| real, legacy `@Tool`, rolldown bundle, dependencies external                                | 235 ms | 238 ms | 245 ms |
| real, legacy `@Tool`, rolldown bundle, dependencies bundled (separate pass, 2 × 20 runs)    | 210 ms | 214 ms | 228 ms |
| empty Nest application context (create, close, exit), one file per source file              | 167 ms | 193 ms | 202 ms |
| the same, bundled                                                                           | 60 ms  | 63 ms  | 68 ms  |
| thin wrapper: Nest application context plus an SDK v2 `McpServer`, one file per source file | 245 ms | 260 ms | 295 ms |
| the same, bundled                                                                           | 90 ms  | 93 ms  | 95 ms  |
| `@nestjs/mcp`, one file per source file                                                     | 233 ms | 275 ms | 314 ms |
| the same, bundled                                                                           | 100 ms | 103 ms | 105 ms |
| the same 57 trivial tools on plain SDK v2, no Nest (separate pass)                          | 72 ms  | 73 ms  | 76 ms  |

Where the time goes:

- **A build alone halves today's startup**: 815 to about 400 ms with one file per source file, because tsx no longer compiles at startup. **The rolldown bundle cuts it to 238 ms**, because the 319 app files become a few chunks, and to 214 ms with the dependencies bundled too.
- **Today's compiled server**, one file per source file, spends about 225 ms loading modules (319 app files and about 300 dependency files: zod 95, yaml 72, ajv 63), about 135 ms in `openSessionToolRegistry` (database, system module, scopes) and 1 ms registering the 57 tools.
- **Nest costs module loading, not bootstrap.** `createApplicationContext` takes 2.8 ms. Importing `@nestjs/common` and `@nestjs/core` file by file takes about 160 ms (about 530 files: rxjs 226, `@nestjs/core` 166, `@nestjs/common` 125). `@nestjs/mcp` adds 52 ms. `NODE_COMPILE_CACHE` does not help. A bundle cuts Nest's cost to about 40 ms over plain Node, so the real server on Nest, bundled with its dependencies, should answer in about 250 ms: under a third of today's time.

### `@nestjs/mcp` or an own wrapper

`@nestjs/mcp` 0.0.5 works under an SWC-compiled ESM build, one file per source file and bundled: a provider injected by type is resolved, `McpStdioServer.listen()` serves stdio, and `McpStdioLogger` keeps Nest's log lines on stderr. It is not the right fit yet:

- **Registration.** It scans decorated provider methods once, at module init. Imperative registration (`McpRegistry.register()`) is an open pull request. Today's server registers the session registry's tools in a loop, filtered by `isAvailable` (57 tools with a turn context, 56 without).
- **Order.** `tools/list` follows the module structure: root providers first, then imported modules, then the `providers` array order, then method order. It is deterministic but implied. Today the order is an explicit list that the tool-table test pins.
- **Errors.** Anything that is not an `HttpException` becomes "Internal server error". Today's domain errors reach Codex verbatim ("Character not found: nope").
- **Maturity.** Five releases since 2026-11-04, 0.0.x, and it requires SDK v2.

Its `tools/list` output is byte-identical to a thin wrapper over SDK v2 for the same schemas: both convert Zod with `~standard.jsonSchema.input({ target: 'draft-2020-12' })`.

The thin wrapper is one provider in the `mcp-server` app, about 40 lines: it builds an SDK `McpServer` from the session's registry, registers each tool in registry order with its Zod schemas, connects `StdioServerTransport`, and closes the server on application shutdown. It ran with the 57 tools under the same build, and it is the faster of the two Nest variants (260 against 275 ms one file per source file, 93 against 103 ms bundled).

### MCP SDK v2 and Zod

- **Zod needs no upgrade.** `package.json` says `^4.1.0`, but the lockfile resolves 4.3.6, which meets SDK v2's `^4.2.0`. Bumping Zod to 4.6.7 would change 4 tools in the snapshot (`strengthValue` becomes `type: ["number", "null"]` instead of `anyOf`, from Zod 4.5.0 on); the schemas mean the same.
- **SDK v2 changes every snapshot entry in one line**: `$schema` goes from draft-07 to draft-2020-12 (114 schemas). With `$schema` ignored, no tool differs.
- **The port is small**: two imports in `src/apps/mcp-server/server.ts`, two in `tests/support/mcp-stdio.ts`, one in the stdio test, two mock paths in `server.test.ts`, the snapshot, and about 15 lines in `tests/tools/parse-error-message.test.ts`, because v2 no longer exports `getParseErrorMessage`. On a copy, `tsc` reported only that import, and 1374 tests passed with only that file failing.
- **Behavior Codex sees**: input validation errors are still `isError` results, with a different text layout; an unknown tool becomes a JSON-RPC error instead of an `isError` result (Codex only calls listed tools). Domain errors do not change.
- **Codex's handshake works with v2.** Codex 0.172 opens with protocol `2025-06-18`; SDK v2 lists it as supported and answers with it. Replaying Codex's three opening messages against the v1 server, the v2 port and `@nestjs/mcp` returned 57 tools each.

The SDK v2 move does not depend on Nest. It fits one PR of its own that re-baselines the snapshot, and it changes `docs/architecture/classes-and-modules.md` (in-process error texts no longer match the SDK's) and the SDK name in `CLAUDE.md`. SDK v1 is still maintained, so there is no deadline.

### Recommendation

- Build `mcp-server` with the rolldown config from section 1 and launch `node <workspace>/apps/mcp-server/dist/main.js`.
- Serve stdio through an own thin wrapper over the MCP SDK, inside a Nest application context whose logger writes to stderr (or `logger: false`).
- Keep the session's tool registry as the source of the list and its order.
- Revisit `@nestjs/mcp` after 0.1, once imperative registration ships, if guards or interceptors around tools become useful.

## 6. Decorators

### TC39 and legacy decorators cannot coexist

`experimentalDecorators` switches the whole compilation. Both directions fail:

- Today's `@Tool` (a TC39 method decorator typed with `ClassMethodDecoratorContext`) under `experimentalDecorators: true`: `error TS1241: Unable to resolve signature of method decorator when called as an expression. Argument of type 'DiceTools' is not assignable to parameter of type 'ToolMethod<…>'.`
- Nest under TC39 decorators: a constructor parameter decorator (`@Inject('NOW')`) fails with `error TS1206: Decorators are not valid here`, and no `design:paramtypes` is emitted, so injection by type cannot work.

A class decorator such as `@Injectable()` happens to type-check in both modes, which can hide the problem in a small example. The decision is per TypeScript compilation, so every library that Nest touches, and every library whose code a Nest app bundles, compiles with legacy decorators. `@Tool` is rewritten in the same change that turns the option on.

### The rewrite

The API stays: `@Tool({ name, description, input, output, isAvailable })` on a method and `toolsOf(instance)`. A legacy method decorator runs once per class, at definition, not per instance, so the definitions go on the prototype and `toolsOf` binds them to the instance on first use:

```ts
/** Only `value`: `TypedPropertyDescriptor` also has `set`, which would make the check invariant. */
type ToolDescriptor<M> = { value?: M };

/** A legacy decorator on a static method receives the constructor: reject it at type level. */
type InstancePrototype<T> = T extends abstract new (...args: never) => unknown ? never : T;

export function Tool<I extends z.ZodObject, O extends z.ZodObject, This extends object = object>(
  options: ToolOptions<I, O, This>
) {
  return function <T extends This>(
    prototype: InstancePrototype<T>,
    _propertyKey: string | symbol,
    descriptor: ToolDescriptor<ToolMethod<I, O, T>>
  ): void {
    // Store { options, method: descriptor.value } in a WeakMap keyed by the prototype.
  };
}

export function toolsOf(instance: object): readonly BoundTool[] {
  // Walk the prototype chain, bind each stored method and isAvailable to `instance`,
  // cache the result per instance, and return the tools in declaration order.
}
```

Verified on a copy of the repo with the rewrite and `experimentalDecorators` plus `emitDecoratorMetadata` on:

- `tsc --noEmit` passes, and all five `@ts-expect-error` cases in `tests/tools/tool-decorator.test.ts` still error: a wrong result type, a wrong input type, an extra input field, a non-promise result, and a static method. The `{ value?: M }` descriptor keeps the check covariant, so a method that takes no parameter is still accepted.
- The full suite passes under Vitest with SWC and under Vitest 5 with Oxc (with the mock fix from section 3), including the tool-table test (57 and 56 tools in order) and the `tools/list` snapshot. The only failing test is the MCP launch from outside the repository, which section 5 explains and the build removes.
- One test expectation changes: `toolsOf(MismatchedTools)` (the class itself) was `['static_tool']` and is now empty. The static case is a type error in both versions.
- `emitDecoratorMetadata` also writes `design:type`, `design:paramtypes` and `design:returntype` for each tool method. They are unused and harmless.

### Sequencing

Under legacy decorators, `tsx` must find the tsconfig, so the MCP launch through `node --import tsx` breaks when Codex starts it from another working directory. The `@Tool` rewrite, the tsconfig flip and the build-based MCP launch land in one PR. If they cannot, the launch names the tsconfig explicitly until the build exists: through tsx's CLI (`tsx --tsconfig <path> …/main.ts`) or `TSX_TSCONFIG_PATH`, which needs an `env` field on `McpStdioServer`.

## 7. Drizzle on better-sqlite3

### Synchronous transactions and savepoints

Traced with better-sqlite3's `verbose` option, on Drizzle 0.45.4 and 1.0.0-rc.6:

| Case                                                                                | Result                                                                                                                                                |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db.transaction((tx) => …)`                                                         | `BEGIN DEFERRED … COMMIT`, returns the callback's value synchronously                                                                                 |
| nested `tx.transaction` that throws, caught by the outer                            | `savepoint sp0 … rollback to savepoint sp0 … COMMIT`; the outer's rows stay                                                                           |
| `inner.rollback()` / outer `tx.rollback()`                                          | rolls back only the savepoint / the whole transaction, then throws `TransactionRollbackError`                                                         |
| `{ behavior: 'immediate' }`                                                         | `BEGIN IMMEDIATE`                                                                                                                                     |
| Drizzle inside today's raw `db.transaction()` (`runInTransaction`), and the reverse | each joins the other through better-sqlite3's own savepoint; an outer rollback undoes both                                                            |
| an **async** callback on 0.45.4                                                     | the types accept it; at run time it throws "Transaction function cannot return a promise", but writes after the `await` stay, outside any transaction |
| an **async** callback on 1.0.0-rc.6                                                 | the types reject it (`Sync drivers can't use async functions in transactions!`); forced through, it commits after the first synchronous part          |

During phase 3 the old repositories and Drizzle share one connection when Drizzle wraps the same `Database` object (`drizzle({ client })`).

### `@nestjs-cls/transactional` does not fit a synchronous driver

On a Nest 12 application context with the Drizzle adapter, the adapter's sync mode (`client.transaction((tx) => { setClient(tx); return fn(); })`) commits a synchronous `@Transactional()` method, rolls back on a throw, and nests with `Propagation.Nested`. But:

- the decorated method returns a promise at run time while its declared type stays synchronous, so a caller that does not await it gets an unhandled rejection;
- `TransactionHost.withTransaction` is typed `() => Promise<unknown>`, and an async callback is exactly the broken case above;
- `NotSupported`, `Never` and `Supports` without an open transaction call `fn().finally(…)` and crash on a synchronous result.

Use an own port instead, proven on both Drizzle versions:

```ts
type SyncWork<T> = () => T extends PromiseLike<unknown> ? never : T;

export abstract class TransactionRunner {
  abstract run<T>(work: SyncWork<T>): T;
}

@Injectable()
export class DrizzleTransactionRunner extends TransactionRunner {
  constructor(@Inject(DRIZZLE) private readonly db: AppDatabase) {
    super();
  }

  run<T>(work: SyncWork<T>): T {
    return this.db.$client.transaction(() => {
      const result = work();
      if (result instanceof Promise) {
        throw new TypeError('Transaction work must be synchronous'); // rolls the transaction back
      }
      return result;
    })();
  }
}
```

Repositories keep using the root Drizzle instance: on one connection every statement runs inside the open transaction, and a nested `run` becomes a savepoint. No async-local context is needed, because no other JavaScript runs during a synchronous transaction. An async callback does not compile, and one forced through a cast is rolled back. This keeps today's `runInTransaction` semantics.

### `drizzle-kit pull` against the baseline

A database migrated by today's `createDatabase` and `runMigrations` (35 tables, 2 FTS5 tables, 31 indexes) was pulled, regenerated, applied to an empty database and compared structurally (columns, foreign keys, index columns, collations and `WHERE`, CHECK texts, `DEFERRABLE`, autoindexes).

drizzle-kit 0.31.11 is unusable: its schema does not parse (CHECKs are cut at the first `)` and repeated on every table), defaults become strings, and partial indexes, `COLLATE NOCASE`, `DESC` and `DEFERRABLE` are lost.

drizzle-kit 1.0.0-rc.6 matches column types, `NOT NULL`, primary keys, all 59 defaults, all 49 CHECKs, the 26 foreign keys with `ON DELETE`, and all 31 indexes (partial `WHERE`, `DESC`, `COLLATE NOCASE`). The remaining differences:

| Object                                                                        | Baseline                               | After pull and generate                                       | Consequence                                                                                                       |
| ----------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `turns`, `progression_records`, `relationship_states`                         | unnamed table-level `UNIQUE (…)`       | dropped                                                       | uniqueness silently lost; add `unique().on(…)` by hand                                                            |
| `encounter_states` and `combatant_slot_states` → `encounter_combatant_states` | `DEFERRABLE INITIALLY DEFERRED`        | plain foreign key                                             | Drizzle cannot express `DEFERRABLE` (neither `sqlite-core` nor drizzle-kit); the cyclic encounter inserts need it |
| `rules_sections_fts`, `compendium_records_fts`                                | `CREATE VIRTUAL TABLE … USING fts5(…)` | ordinary tables with invalid column types; `generate` crashes | FTS5 stays hand-written SQL, excluded from `schema.ts` with `tablesFilter`                                        |
| FTS5 shadow tables                                                            | created by FTS5                        | skipped                                                       | none                                                                                                              |
| `schema_migrations`                                                           | today's migration table                | pulled as a table                                             | exclude with `tablesFilter`                                                                                       |

With the three `unique()` constraints added and FTS5 filtered out, the regenerated schema equals the baseline except for the two `DEFERRABLE` clauses and the FTS5 tables.

**Table rebuilds are a hazard.** A change SQLite cannot `ALTER` makes drizzle-kit generate a rebuild (`__new_x`, copy, drop, rename). Adding a default to `combatant_slot_states.state` rebuilt that table without `DEFERRABLE`. Adding a default to `encounter_states.status` and applying it with Drizzle's `migrate()` deleted every `encounter_combatant_states` row: the migrator wraps all pending migrations in `BEGIN … COMMIT`, SQLite ignores `PRAGMA foreign_keys=OFF` inside a transaction, and the `DROP TABLE` cascades. A runner that turns foreign keys off outside the transaction and runs `PRAGMA foreign_key_check` before the commit kept the rows.

### Taking over the migration history

Drizzle 0.45 records migrations in `__drizzle_migrations (id, hash, created_at)` and applies only migrations newer than the last row, so a migration merged later with an older timestamp never runs. Drizzle 1.0 adds `name` and `applied_at`, matches migrations by folder name, applies every missing one, and does not check hashes.

The procedure, proven on the migrated database above:

1. `drizzle.config.ts` with `tablesFilter: ['!*_fts', '!*_fts_*', '!schema_migrations']`. `pull` writes `schema.ts`; add the three `unique()` constraints by hand, and declare the deferrable foreign keys without the clause, with a comment that points to the baseline.
2. `drizzle-kit generate --name baseline`, so the snapshot matches `schema.ts`. Replace that migration's SQL with `0001_baseline.sql` verbatim, with a `--> statement-breakpoint` after each statement. FTS5 and `DEFERRABLE` then stay exact.
3. At startup, a database with `schema_migrations = ['0001_baseline.sql']` and no `__drizzle_migrations` adopts the baseline in one transaction: create the Drizzle table, insert the baseline row, drop `schema_migrations`. Any other legacy history is refused, as `assertKnownMigrationHistory` does today.
4. Results: an existing database adopts the baseline and a second start does nothing; a fresh database gets the same schema (0 structural differences, FTS5 and `DEFERRABLE` included); `generate` without changes reports no changes; a new column produces one `ALTER TABLE … ADD`, which applies to existing and fresh databases alike.

### Recommendation

- `drizzle-orm` and `drizzle-kit` 1.0, pinned to the exact release candidate until 1.0.0 ships: ESM-only, a usable `pull`, migrations tracked by name, async transaction callbacks rejected by the types. Add `@types/better-sqlite3` and drop the hand-declared `GameDb` type.
- Wire the client with `@nestjs/drizzle` 0.0.2 (it closes the client on `app.close()`) or a plain provider.
- Transactions through the own synchronous `TransactionRunner` port; no `@nestjs-cls/transactional`.
- Migrations in drizzle-kit 1.0's folder format, with the hand-written baseline as the first migration, applied by an own small runner over `readMigrationFiles` from `drizzle-orm/migrator`: legacy adoption, foreign keys off outside the transaction, `foreign_key_check` before the commit. Not Drizzle's `migrate()`.
- FTS5, the `DEFERRABLE` foreign keys and any rebuild of those tables stay hand-written SQL (`drizzle-kit generate --custom`). Every generated rebuild is reviewed.

## 8. ESLint

### `strictTypeChecked` with `@nx/eslint-plugin`

Tried on an Nx 24.1 workspace in the TypeScript solution setup (project references, one `tsconfig.json` per project that only references `tsconfig.app.json` or `tsconfig.lib.json` and `tsconfig.spec.json`), with a Nest app and a library:

```js
// eslint.config.mjs
import js from '@eslint/js';
import nx from '@nx/eslint-plugin';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  ...nx.configs['flat/base'], // registers the @nx plugin and ignores .nx
  { ignores: ['**/dist', '**/out-tsc', '**/test-output'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname }
    },
    rules: {
      // Nest modules are empty classes that carry @Module; the owner allows this one option.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      '@nx/enforce-module-boundaries': [
        'error',
        // The constraints come from the architecture spec (SW-72).
        { enforceBuildableLibDependency: true, depConstraints: [] }
      ]
    }
  }
);
```

- **Typed linting works with project references.** `projectService` finds each file through the referencing `tsconfig.json`; no file was reported as missing from the project service.
- **`allowWithDecorator`** lets `@Module({ … }) export class AppModule {}` through and still rejects an undecorated empty class (`Unexpected empty class`).
- **The boundary rule works** (`A project tagged with "type:app" can only depend on libs tagged with "type:feature"`), but it reads Nx's project graph. Run right after a dependency was added to a `package.json`, plain `eslint` used the stale graph and missed the violation; once Nx had recomputed the graph, it reported it. Run lint through Nx (`nx affected -t lint`, `nx run-many -t lint`), which refreshes the graph first, not as a bare `eslint .`.
- **Generated code does not pass `strictTypeChecked`.** The `main.ts` that `@nx/nest:application` writes fails `no-implied-eval` (its ready-signal loader uses `new Function`), `restrict-template-expressions` and `no-floating-promises`. The generated HTTP app is stripped anyway; generated libraries need the same review.

### `import type` and decorator metadata

The metadata table in section 1 shows what happens: a class imported with `import type` becomes `Function` (`tsc`) or `Object` (SWC and Oxc) in `design:paramtypes`. Nest then fails at bootstrap, with a clear message:

```
Nest can't resolve dependencies of the BadGreeter (?, Object, NOW). Please make sure that the argument at index [0] is available in the current module.
```

No typescript-eslint rule prevents it. `strictTypeChecked` does not include `consistent-type-imports`, and that rule skips files with decorators when both decorator options are set, so it neither causes nor catches the mistake.

A small local rule does. The prototype (about 40 lines, in `eslint/` next to today's `boundaries.mjs`) records the names imported with `import type` or `import { type X }` and reports a constructor parameter of a decorated class whose type is one of them, unless the parameter has a decorator of its own (`@Inject(token)`). On a probe it reported both type-only parameters and skipped the `@Inject('NOW')` one:

```
8:29  error  'Clock' is imported as a type, so Nest cannot inject it by class. Import it as a value       local/no-type-import-injection
9:29  error  'ProbeValue' is imported as a type, so Nest cannot inject it by class. Import it as a value  local/no-type-import-injection
```

It needs no type information, so it is cheap. Aliases and unions also lose the class (section 1); a test per app that creates its root module's application context catches those, and every other wiring mistake, at bootstrap.

### Recommendation

- The flat config above: `nx.configs['flat/base']`, `js.configs.recommended`, `tseslint.configs.strictTypeChecked` with `projectService`, `no-extraneous-class` with `allowWithDecorator`, and `@nx/enforce-module-boundaries` with the spec's constraints. Keep the repo's own rules (`restrict-template-expressions` with numbers, the function and file length caps, Prettier last).
- Add the local `no-type-import-injection` rule.
- Run lint through Nx.

## 9. CI

### Today

One job on `ubuntu-latest`, about 3 minutes per run. Step times from the last runs of `.github/workflows/ci.yml`: `npm ci` 13 to 16 s, Prettier 7 to 9 s, ESLint 19 to 23 s, `tsc` 7 to 10 s, the tests 100 to 133 s (sequential), `module:check` 2 s. The repo is private, so the runner has 2 vCPUs; public repositories get 4.

### What the workflow runs under Nx

```yaml
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0 # affected needs the history
          filter: tree:0
      - uses: actions/setup-node@v7
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci
      - uses: actions/cache@v6 # Nx's local cache, restored from earlier runs
        with:
          path: ~/.nx
          key: nx-${{ runner.os }}-${{ hashFiles('package-lock.json') }}-${{ github.sha }}
          restore-keys: nx-${{ runner.os }}-${{ hashFiles('package-lock.json') }}-
      - uses: nrwl/nx-set-shas@v5 # NX_BASE: the last commit on main whose run succeeded
      - run: npx nx sync:check
      - run: npx prettier --check .
      - if: github.event_name == 'pull_request'
        run: npx nx affected -t lint typecheck test build check-modules
      - if: github.event_name == 'push'
        run: npx nx run-many -t lint typecheck test build check-modules
```

- **`affected` on pull requests, `run-many` on `main`.** A pull request runs only the tasks whose inputs changed (Nx 24 selects tasks, not projects); a docs-only change runs nothing but Prettier and `sync:check`. Each squash merge then runs everything once on `main`, which also catches two pull requests that pass alone and fail together.
- **Inputs decide what is affected.** Since Nx 24 a task without accurate `inputs` can be skipped. `check-modules` is a target of the `module-check` app that depends on its `build` and takes `{workspaceRoot}/systems/**/*` as an input, so a change to a system module runs it.
- **Caching without Nx Cloud.** Nx keeps its local cache in `~/.nx/<workspace-id>/cache` (since Nx 23.2). `actions/cache` carries it between runs. GitHub scopes caches by branch: a pull request reads the cache of `main` but writes only its own, so a pull request cannot poison what `main` restores. The self-hosted remote cache packages are deprecated (CVE-2025-36852) and not needed.
- **Prettier stays a plain step** over every file, as today; `nx format:check` would only add a second way to run it.
- **`--parallel`** defaults to 3 tasks. On 2 vCPUs, lint, type checking and tests then overlap instead of running one after another.

### Clean run time

Measured locally on a copy with Nx 24.1 and Vitest 5 (14 cores, so parallel tasks gain more here than on a 2-vCPU runner). On the copy, `typecheck` and `check-modules` were the existing `check` and `module:check` scripts:

| Run                                                                                                                | Time          |
| ------------------------------------------------------------------------------------------------------------------ | ------------- |
| today's CI steps one after another: Prettier, ESLint, `tsc`, tests with `--no-file-parallelism`, module check      | 82 s          |
| Prettier, then `nx run-many -t lint typecheck test check-modules --parallel=3 --skip-nx-cache`, tests on 2 workers | 37 s          |
| `npm ci` with a warm npm cache: today (385 packages) / with Nx, Vitest 5, SWC and Nest (796 packages)              | 3.8 s / 7.4 s |

Estimate for the 2-vCPU runner, from today's step times: `npm ci` about 15 s slower than today's 13 to 16 s; lint, type checking and tests overlapping, with the tests on 2 workers instead of 100 to 133 s sequential; rolldown builds in well under a second per app; about 3 s of Nx overhead. A clean run should take about 2 minutes instead of about 3, and a docs-only pull request well under a minute (checkout, `npm ci`, `sync:check`, Prettier). The first phase 1 pull request (SW-74) measures the real number.

### Recommendation

The workflow above: `affected` for pull requests, `run-many` for `main`, the Nx cache through `actions/cache`, Prettier and `nx sync:check` as plain steps, and `check-modules` as an Nx target with `systems/` as an input.

## Recommended configuration

**Versions.** Node 26 and npm workspaces, as today. `nx` and the `@nx/*` plugins 24.1.0 (`@nx/js`, `@nx/rolldown`, `@nx/vitest`, `@nx/eslint`, `@nx/eslint-plugin`), pinned together and upgraded with `nx migrate`. TypeScript `~6.0.3`. `@nestjs/core`, `@nestjs/common` and `@nestjs/testing` 12.6, `reflect-metadata` 0.2. rolldown 1.3. Vitest 5.1 and Vite 8.4. MCP SDK v1 for now and v2 in a PR of its own. `drizzle-orm` and `drizzle-kit` pinned to 1.0.0-rc.6 for phase 3, with `@types/better-sqlite3`. tsx leaves once every app runs from its bundle.

**Not used.** webpack and the CommonJS app that `@nx/nest:application` generates, esbuild, tsc emit, `@nestjs/mcp` (until 0.1 with imperative registration), `nest-commander`, `@nestjs-cls/transactional`.

**TypeScript.** The TS solution setup that Nx 24 generates (npm workspaces, project references, `nx sync`). In `tsconfig.base.json`: `"module": "preserve"`, `experimentalDecorators`, `emitDecoratorMetadata`, `isolatedModules`, `strict`, `target` ES2023, plus `jsx: react-jsx` in the TUI's projects. Libraries are not buildable; their `exports` point at `./src/index.ts`. `tsc` only type-checks.

**Apps.** Each app is bundled by rolldown to ESM with `keepNames` and the tsconfig's decorator options (section 1). `tui` and `module-check` keep their dependencies external; `mcp-server` bundles them except better-sqlite3, `@openai/codex-sdk` and Nest's optional packages. The migrations folder is copied next to the bundle, the systems root comes from configuration, and the TUI app provides the built MCP server's path. Every app runs on a Nest application context whose logger writes to stderr or is off. Codex launches `node <workspace>/apps/mcp-server/dist/main.js` with today's arguments; the server serves stdio through an own thin wrapper over the MCP SDK, in the session registry's order. `module-check` parses its arguments with `node:util` `parseArgs`.

**Tests.** `@nx/vitest`'s inferred `test` target and one `vitest.config.mts` per project, on Vite 8's Oxc transform, with `test.env.FORCE_COLOR = '0'` and without `--no-file-parallelism` (after SW-100). One test per app creates its root module's application context, so wiring mistakes fail in CI. The `test` targets of the projects whose tests spawn the real MCP server depend on `mcp-server:build`.

**Lint.** The flat config in section 8, with the local `no-type-import-injection` rule, run through Nx.

**Dev loop.** `npm run dev` is `nx run tui:build --tui=false && node apps/tui/dist/main.js`; `npm run module:check` is `nx run module-check:check-modules`. Each app's `serve` target runs its bundle, not its sources.

**Persistence (phase 3).** Drizzle on the same better-sqlite3 connection, an own synchronous `TransactionRunner`, the hand-written baseline as Drizzle's first migration, an own migration runner, and FTS5 and the `DEFERRABLE` foreign keys in hand-written SQL (section 7).

**CI.** The workflow in section 9: `nx affected` on pull requests, `nx run-many` on `main`, the Nx cache through `actions/cache`, Prettier and `nx sync:check` as plain steps.

**Order in phase 1.**

1. Switch to `"module": "preserve"`; today's `.js` imports keep compiling.
2. Replace the three `import.meta.url` resource lookups: copy the migrations folder next to each bundle, take the systems root from configuration, and let the TUI provide the MCP server's path. The first bundle, the MCP server in step 3, breaks without them.
3. Rewrite `@Tool`, turn on both decorator options and launch the MCP server from a build, in one PR, with the tests that spawn the server running against the bundle. If they must be split, the tsx launch names the tsconfig explicitly in between (section 6).
4. Fix SW-100 before tests run in parallel.

### Effect on planned issues

- SW-84 plans `module-check` on `nest-commander`. A plain application context with `parseArgs` starts 70 ms faster (182 against 255 ms median) and avoids a CommonJS dependency, its prompt stack and a peer-dependency override. `nest-commander` 3.21 does work from ESM on Nest 12 (named imports, `--help`, injection by type) once `overrides` pins `@golevelup/nestjs-discovery` 7.1.0; keep it as the fallback if the CLI grows subcommands.
- SW-85 plans the GM's tools as `@nestjs/mcp` `@Tool` providers. Section 5 recommends an own thin wrapper until `@nestjs/mcp` ships imperative registration; the tools can still be Nest providers in each library, registered into the session's registry.

## Risks and fallbacks

| Risk                                                                                                  | Fallback                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Oxc's legacy decorator metadata is younger than SWC's and may differ in a case this spike did not try | Switch the transform to SWC: `unplugin-swc` in Vitest (measured, drop-in) and Rspack with `builtin:swc-loader` for the builds (built and run). The per-app bootstrap test catches a difference. |
| rolldown 1.x or `@nx/rolldown` changes behavior (ESM output, `keepNames`, inferred targets)           | Pin the versions, upgrade with `nx migrate`, check `nx show project` after each upgrade. Rspack is the fallback bundler.                                                                        |
| Nest makes the MCP server start too slowly for every GM thread                                        | Bundle its dependencies (planned, measured), keep its Nest module graph small, and load heavy modules lazily.                                                                                   |
| SDK v2's draft-2020-12 `$schema` is new to Codex; no live model call was made                         | Strip or override `$schema` in the wrapper, or stay on SDK v1, which is still maintained.                                                                                                       |
| Parallel tests stay flaky after SW-100                                                                | Run each project's tests with `--no-file-parallelism` and Nx's test tasks with `--parallel=1` until fixed; the suite is then as slow as today, not slower.                                      |
| Nx's terminal UI or agent mode takes the terminal away from the TUI                                   | `npm run dev` starts the bundle with `node` directly; `--tui=false` or `NX_TUI=false` for `nx run`.                                                                                             |
| `@nx/enforce-module-boundaries` reads a stale project graph                                           | Run lint only through Nx (CI runs `nx affected -t lint`), which recomputes the graph.                                                                                                           |
| TypeScript 7 becomes the only maintained line before the tools support it                             | Stay on 6.0 for the API and add TypeScript 7's `tsc` as `@typescript/native` for `typecheck`, as Nx documents. Emit never depends on `tsc`.                                                     |
| Drizzle 1.0 stays a release candidate                                                                 | Pin the exact version; or run 0.45.4 with a hand-written schema and the own migration runner. drizzle-kit 0.31's `pull` is unusable either way.                                                 |
| A generated Drizzle rebuild drops `DEFERRABLE` or cascades deletes                                    | Hand-written SQL for those tables, the own migration runner, review of every `__new_` migration, and a test that compares a fresh database with the baseline schema.                            |
| tsx under legacy decorators breaks when started from another working directory                        | Land the build-based MCP launch with the decorator change, or name the tsconfig in the tsx launch until then.                                                                                   |

## Corrections for the repo skills

The `nestjs` and `nx` skills were written before this spike and leave these choices open. Phase 1 (SW-74) updates them:

- `nx` (`references/generators.md`, `references/testing.md`) and `nestjs` (`references/toolchain.md`): rolldown 1.3 does emit decorator metadata, from the tsconfig or `transform.decorator`, and agrees with SWC on every case tried; it needs `keepNames`, and the Oxc helpers must be bundled. Vite 8's Oxc transform is not "partial" compared with SWC on those cases.
- `nx` (`references/generators.md`): the `serve` target that `@nx/js/node` infers from the `// @nx-target-name: serve` header runs `node --watch src/main.ts`, which cannot run this code; `@nx/rolldown/plugin` infers only `build`.
- `nestjs` (`references/toolchain.md`): the open questions (bundler, ESM or CommonJS, SWC or `tsc`, the dev runner, TypeScript 7's metadata) are answered here; TypeScript 7's emit no longer matters because `tsc` does not emit.
- `nestjs` (`references/cli-and-mcp.md`): `nest-commander` 3.21 works from ESM on Nest 12, and the `overrides` entry silences the peer warning; the repo uses an application context with `parseArgs` instead. `@nestjs/mcp` masks non-HTTP errors as "Internal server error" and lists tools in module order.
