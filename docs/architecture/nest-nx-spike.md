# NestJS and Nx toolchain spike

This report answers the toolchain questions of SW-73 before phase 1 of the move to an Nx monorepo of NestJS apps. Each finding says what was tried, what worked, the numbers, and the configuration to use. The report ends with one recommended configuration and the risks that remain.

The prototypes ran on copies of `main` at `bbce92d` and are not part of the repo.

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

| #   | Question                  | Answer                                                                                                                                                                                                                           |
| --- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Build per app             | Bundle each app with rolldown to ESM. Oxc emits the decorator metadata from the tsconfig. Third-party packages, better-sqlite3 among them, stay external.                                                                        |
| 2   | Imports without `.js`     | `module: "preserve"` (bundler resolution). Type checking, the bundles and the tests resolve extensionless imports, and today's `.js` imports keep compiling.                                                                     |
| 3   | Tests                     | See section 3.                                                                                                                                                                                                                   |
| 4   | Dev loop                  | See section 4.                                                                                                                                                                                                                   |
| 5   | MCP child process         | `node <workspace>/apps/mcp-server/dist/main.js`, no loader. A build halves today's startup; Nest adds module-loading time that a bundle mostly removes. Own thin wrapper over the MCP SDK, not `@nestjs/mcp`.                    |
| 6   | Decorators                | Confirmed: TC39 and legacy decorators cannot share one TypeScript project. A legacy `@Tool` keeps the same API and all five type-level checks.                                                                                   |
| 7   | Drizzle on better-sqlite3 | Synchronous transactions and savepoints work. `@nestjs-cls/transactional` does not work with a synchronous driver: use an own `TransactionRunner`. drizzle-kit 1.0 `pull` is close; FTS5 and `DEFERRABLE` stay hand-written SQL. |
| 8   | ESLint                    | See section 8.                                                                                                                                                                                                                   |
| 9   | CI                        | See section 9.                                                                                                                                                                                                                   |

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

The rolldown and SWC builds of the TUI render their first frame on a 120×40 pseudo-terminal: about 0.5 to 0.75 s, against about 1.0 s for today's `tsx` start. `module-check` from the SWC build prints `OK dnd5e-basic@1.0.0, example-fantasy@0.2.0, reference-adventure@0.1.0`, as today.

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

Phase 1 must give each a location that survives bundling: copy the migrations next to the bundle as an asset (or import them as text), resolve the systems root from the workspace or from configuration, and let the TUI app tell the session where the built MCP server is (section 5).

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

Why rolldown over the other working builds:

- It is what Nx 24.1 generates for an ESM Node app; only `keepNames` and the two decorator options in the tsconfig are added.
- Vitest 5 runs on Vite 8, which uses the same Oxc transform with the same tsconfig options. Tests and builds then compile decorators the same way (section 3).
- It keeps run-time `import.meta.url`, so a wrong resource path fails at once instead of silently reading the source tree.
- It needs no overrides to produce ESM.

Rspack with `builtin:swc-loader` is the fallback if Oxc's decorator support ever falls short; it is proven to work with `experiments.outputModule`, `parser.javascript.url: false` and the externals above.

## 2. Imports without `.js`

### What was done

A script removed the `.js` suffix from every relative import in `src/` and `tests/`: 1217 specifiers in 399 of 585 files. The `#` alias imports kept their `.js`, so the tree mixed both styles. The tsconfig switched to `"module": "preserve"`, which implies `"moduleResolution": "bundler"`.

### Results

| Check                                        | Result                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `tsc --noEmit`, TypeScript 5.9 and 6.0.3     | passes, with `experimentalDecorators`, `emitDecoratorMetadata`, `isolatedModules` and `verbatimModuleSyntax` |
| the same extensionless tree under `nodenext` | 1217 errors TS2835 ("Relative import paths need explicit file extensions"): bundler resolution is required   |
| today's tree, with `.js`, under `preserve`   | passes unchanged, so phase 1 can switch the resolution first and drop the suffixes later                     |
| rolldown and Rspack bundles                  | resolve extensionless relative imports and `#` aliases with `.js`                                            |
| SWC one file per source file                 | needs `module.resolveFully: true`; plain output keeps `./server`, which Node cannot load                     |
| Vitest (Vite resolver)                       | see section 3                                                                                                |
| ESLint                                       | see section 8                                                                                                |

`module: "preserve"` also allows `import x = require()` and keeps whatever module syntax is written, which is right for code that only a bundler and the type checker see. TypeScript 6 deprecates `moduleResolution: "node10"`, not `bundler`.

### Recommendation

Use `"module": "preserve"` in `tsconfig.base.json`. Never emit JavaScript with `tsc`: `tsc` only type-checks (`noEmit`, or `emitDeclarationOnly` for project references), rolldown builds the apps, and Vite runs the tests.

## 3. Tests

Measurements are being collected; this section is filled in before review.

## 4. Dev loop

Measurements are being collected; this section is filled in before review.

## 5. MCP child process

### Launch once there is a build

Codex runs `process.execPath` with the absolute path of the built entry, `<workspace>/apps/mcp-server/dist/main.js`, and the same arguments as today, without `--import`. `parseMcpServerArgs` and its tests lose the leading `--import <loader> <entry>`.

The play library cannot compute that path from its own `import.meta.url` once it is bundled into the TUI. The TUI app, which owns the composition, resolves it relative to its own bundle and provides it to the session through an injection token. The TUI project declares `implicitDependencies: ["mcp-server"]` and its `build` and `serve` targets depend on `^build`, so the MCP server is always built first.

Today the launch already depends on the working directory: with legacy decorators, `node --import tsx …/main.ts` started outside the repository cannot find `tsconfig.json`, compiles `@Tool` as a TC39 decorator and crashes (`TypeError: Cannot read properties of undefined (reading 'value')`); the TUI under the same condition fails with `React is not defined`. The MCP stdio test "serves tools when launched from a working directory outside the repository" catches it. A built entry has no such dependency. On Node 26, tsx also prints `DEP0205 module.register() is deprecated` on every start.

### Startup to the first `tools/list` response

The harness spawns the process, sends Codex 0.172's exact opening (`initialize` with protocol `2025-06-18`, `notifications/initialized`, `tools/list`) and stops the clock on the `tools/list` result. 20 runs after 2 warm-ups; the machine had a load average of 4 to 6.

| Process                                                                                                        | min    | median | p90    |
| -------------------------------------------------------------------------------------------------------------- | ------ | ------ | ------ |
| `node -e 0` (spawn to exit, the floor)                                                                         | 22 ms  | 23 ms  | 24 ms  |
| today, as Codex launches it: `node --import tsx …/main.ts`, SDK v1, the real 57 tools                          | 657 ms | 818 ms | 868 ms |
| today's code compiled ahead of time (one file per source file), no tsx                                         | 345 ms | 406 ms | 557 ms |
| minimal `@nestjs/mcp` server, 57 trivial tools on 8 providers, SWC one file per source file                    | 270 ms | 287 ms | 309 ms |
| the same, bundled into one file                                                                                | 106 ms | 108 ms | 118 ms |
| thin wrapper: Nest application context plus an SDK v2 `McpServer`, the same 57 tools, one file per source file | 229 ms | 254 ms | 270 ms |
| the same, bundled                                                                                              | 95 ms  | 98 ms  | 106 ms |
| the same 57 tools on plain SDK v2, no Nest                                                                     | 72 ms  | 73 ms  | 76 ms  |
| an empty Nest application context (create, close, exit), one file per source file                              | 168 ms | 186 ms | 197 ms |
| the same, bundled                                                                                              | 64 ms  | 66 ms  | 69 ms  |

Where the time goes:

- **A build alone halves today's startup**: 818 to 406 ms, because tsx no longer compiles at startup.
- **Today's compiled server** spends about 225 ms loading modules (319 app files and about 300 dependency files: zod 95, yaml 72, ajv 63), about 135 ms in `openSessionToolRegistry` (database, system module, scopes) and 1 ms registering the 57 tools.
- **Nest costs module loading, not bootstrap.** `createApplicationContext` takes 2.8 ms. Importing `@nestjs/common` and `@nestjs/core` file by file takes about 160 ms (about 530 files: rxjs 226, `@nestjs/core` 166, `@nestjs/common` 125). `@nestjs/mcp` adds 52 ms. `NODE_COMPILE_CACHE` does not help. A bundle cuts Nest's cost to about 40 ms over plain Node.

### `@nestjs/mcp` or an own wrapper

`@nestjs/mcp` 0.0.5 works under an SWC-compiled ESM build: a provider injected by type is resolved, `McpStdioServer.listen()` serves stdio, and `McpStdioLogger` keeps Nest's log lines on stderr. It is not the right fit yet:

- **Registration.** It scans decorated provider methods once, at module init. Imperative registration (`McpRegistry.register()`) is an open pull request. Today's server registers the session registry's tools in a loop, filtered by `isAvailable` (57 tools with a turn context, 56 without).
- **Order.** `tools/list` follows the module structure: root providers first, then imported modules, then the `providers` array order, then method order. It is deterministic but implied. Today the order is an explicit list that the tool-table test pins.
- **Errors.** Anything that is not an `HttpException` becomes "Internal server error". Today's domain errors reach Codex verbatim ("Character not found: nope").
- **Maturity.** Five releases since 2026-11-04, 0.0.x, and it requires SDK v2.

Its `tools/list` output is byte-identical to a thin wrapper over SDK v2 for the same schemas: both convert Zod with `~standard.jsonSchema.input({ target: 'draft-2020-12' })`.

The thin wrapper is one provider in the `mcp-server` app, about 40 lines: it builds an SDK `McpServer` from the session's registry, registers each tool in registry order with its Zod schemas, connects `StdioServerTransport`, and closes the server on application shutdown. It ran with the 57 tools under the same build, and it is the faster of the two Nest variants (254 against 287 ms one file per source file, 98 against 108 ms bundled).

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
- The full suite passes under Vitest with SWC and under Vitest 5 with Oxc, including the tool-table test (57 and 56 tools in order) and the `tools/list` snapshot. The only failing test is the MCP launch from outside the repository, which section 5 explains and the build removes.
- One test expectation changes: `toolsOf(MismatchedTools)` (the class itself) was `['static_tool']` and is now empty. The static case is a type error in both versions.
- `emitDecoratorMetadata` also writes `design:type`, `design:paramtypes` and `design:returntype` for each tool method. They are unused and harmless.

### Sequencing

Under legacy decorators, `tsx` must find the tsconfig, so the MCP launch through `node --import tsx` breaks when Codex starts it from another working directory. The `@Tool` rewrite, the tsconfig flip and the build-based MCP launch land in one PR; if they cannot, the launch sets `TSX_TSCONFIG_PATH` to the repo's tsconfig until the build exists.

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

Measurements are being collected; this section is filled in before review.

## 9. CI

Measurements are being collected; this section is filled in before review.
