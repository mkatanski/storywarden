# Toolchain: module format, compilers, TypeScript and ESLint settings

Sources: docs.nestjs.com "Migration guide" (v12), "Recipes > SWC", "CLI > Workspaces";
typescript-eslint blog "Changes to consistent-type-imports with decorators"; TypeScript 7.0
release notes; section 10 of `docs/architecture/design.md` and the archived toolchain spike
(`docs/architecture/history/2026-11-nestjs-nx-spike.md`). Checked 2026-11-27.

This file lists the facts behind each toolchain decision; the spike report has the measurements.

## Contents

- Facts that constrain the toolchain
- Which compilers emit decorator metadata
- What this repo uses
- Imports without the `.js` suffix
- Running code in development
- tsconfig settings
- ESLint settings
- TypeScript 7

## Facts that constrain the toolchain

- **Nest 12 packages are ESM-only** (`"type": "module"`). A CommonJS app still runs on them
  through Node's `require(esm)`, but that fails on an ESM graph with top-level `await`: ink is
  one, so `require('ink')` throws `ERR_REQUIRE_ASYNC_MODULE` on Node 26. The repo is ESM
  everywhere.
- **`nest new` asks for CommonJS or ESM.** ESM projects get Vitest, CommonJS projects Jest,
  and both get oxlint. This repo keeps ESLint with typescript-eslint `strictTypeChecked`.
- **Nest needs legacy decorators with metadata**: `experimentalDecorators` and
  `emitDecoratorMetadata`. TC39 standard decorators do not emit parameter types, so
  constructor injection by type does not work with them.
- **Legacy decorators are all or nothing.** `experimentalDecorators` switches every decorator
  in the compilation, so every decorator of the repo is a legacy one: the repo's own `@Tool`
  (`libs/core/src/mcp/tool.decorator.ts`) records its methods on the class's prototype when the class is
  defined, and `toolsOf(instance)` binds them.
- **CQRS looks event handlers up by class name** (`on${event.constructor.name}`), so anything
  that renames classes breaks aggregates silently. A bundler renames identifiers that collide
  across modules unless it keeps names.
- **The Nest CLI and schematics need TypeScript 6**, and typescript-eslint 8 supports
  TypeScript below 6.1. `npm i -D typescript` installs 7.0, so the version is pinned (`~6.0.3`).
- **`nest-commander` 3.21 is CommonJS** and loads the ESM-only Nest packages through
  `require(esm)`; it works from ESM (see `cli-and-mcp.md`), but the repo does not use it.

## Which compilers emit decorator metadata

| Tool                                     | `design:paramtypes` | Notes                                                                                                          |
| ---------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------- |
| `tsc` (TypeScript 5.x/6.x)               | yes                 | slower, type-checks, no bundling; an `import type` class becomes `Function`                                    |
| SWC (`@swc/core`, `unplugin-swc`)        | yes                 | `jsc.transform.legacyDecorator`, `jsc.transform.decoratorMetadata`; `unplugin-swc` reads them from a tsconfig  |
| Rspack `builtin:swc-loader`              | yes                 | SWC inside the bundler; the repo's fallback bundler                                                            |
| Oxc: rolldown 1.3, Vite 8 (Vitest 5)     | yes                 | reads both options from the tsconfig (or `transform.decorator`); agrees with SWC on every case the spike tried |
| esbuild, tsx, Vite 7 and older (esbuild) | no                  | injection by type silently yields `undefined`                                                                  |

With every compiler that emits it, a class imported as a value is recorded as the class, and
anything else (`import type`, a type alias, a union with `undefined`, an interface) as `Object`
(`Function` with `tsc` for `import type`). Inject a class imported as a value, and use
`@Inject(token)` for anything else. The local ESLint rule `local/no-type-import-injection`
catches the `import type` case.

SWC compiles each file alone, so decorator metadata that names a class from a circular import
can hit the class before it is defined. The Nest SWC recipe's fix is a type wrapper,
`export type WrapperType<T> = T;`, used as the parameter type (`WrapperType<OtherService>`),
also on `forwardRef` injections.

## What this repo uses

| Concern       | Decision                                                                                                                                                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Module format | ESM everywhere; each app's `package.json` has `"type": "module"`                                                                                                                                                                                    |
| Resolution    | `"module": "preserve"` (bundler resolution) in `tsconfig.base.json`                                                                                                                                                                                 |
| Build         | rolldown per app (`apps/<app>/rolldown.config.ts`, the `build` target `@nx/rolldown/plugin` infers): one ESM bundle in `dist/`, `keepNames: true`, Oxc helpers bundled, better-sqlite3 always external, the migrations copied to `dist/migrations/` |
| Tests         | Vitest 5 on Vite 8 with the Oxc transform and no plugin, so tests compile decorators as the bundles do; `unplugin-swc` is the fallback                                                                                                              |
| Type checking | `tsc --build` with project references only type-checks (`emitDeclarationOnly`, declarations in `out-tsc/`); it never emits JavaScript                                                                                                               |
| Running       | every app runs from its bundle with plain `node`; no tsx, no loader                                                                                                                                                                                 |
| Not used      | webpack and the CommonJS app of `@nx/nest:application`, esbuild, `tsc` emit, `@nestjs/mcp` (0.0.x), `nest-commander`, `@nestjs-cls/transactional`                                                                                                   |

The rolldown config of each app comes from `defineAppBundle` in `tools/build/app-bundle.ts`.
`tui` and `module-check` keep the third-party packages in their `package.json` external;
`mcp-server` bundles them for a fast start, except better-sqlite3 (a native addon) and
`@openai/codex-sdk` (it finds its own binary). Workspace code is always bundled from source.

## Imports without the `.js` suffix

Imports in this repo carry no `.js` suffix. With ESM, Node cannot resolve
`./encounter` on its own, so only the bundler and the type checker ever see the source: bundler
resolution (`"module": "preserve"`) type-checks extensionless imports, rolldown and Vite resolve
them, and nothing runs the sources with Node. No relative import in the repo carries a `.js`
suffix.

The Nest docs' examples use `.js` suffixes because they target plain `nodenext` ESM. Do not copy
the suffixes into this repo. Nx's Nest app generator writes CommonJS with webpack; Nx's plain
Node app generator writes native ESM with `.ts` imports and `rewriteRelativeImportExtensions`.
Neither is what this repo uses.

## Running code in development

- `tsx` is esbuild-based (no metadata), and Node's type stripping rejects decorators and
  parameter properties (`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`), so nothing runs the sources.
- `npm run dev` builds the TUI (and through its `implicitDependencies` the MCP server) with Nx,
  then runs `node apps/tui/dist/main.js` as npm's direct child, so ink owns the terminal. Nx's
  terminal UI would take the keystrokes of a task it runs, so the build runs with `--tui=false`.
- Codex launches `node <workspace>/apps/mcp-server/dist/main.js` with the session's arguments.
- `reflect-metadata` is a peer dependency of `@nestjs/common` and `@nestjs/core`. The root
  `package.json` installs it, and both Nest packages import it in their entry points, so it loads
  once, before any decorated class; the repo's code never imports it.

## tsconfig settings

The repo's `tsconfig.base.json`:

```jsonc
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "preserve", // bundler resolution; extensionless imports type-check
    "strict": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "isolatedModules": true, // each file must compile alone, as Oxc compiles it
    "skipLibCheck": true,
    "experimentalDecorators": true, // required by Nest
    "emitDecoratorMetadata": true, // required for injection by type
    "composite": true, // project references
    "emitDeclarationOnly": true // tsc writes declarations to out-tsc/, never JavaScript
  }
}
```

The `nest new` template also sets `strictPropertyInitialization: false` for DTO and entity
classes; the repo keeps it on. Vite 8's Oxc transform and rolldown read the decorator options
from the tsconfig the file belongs to, so every tsconfig that a spec or a bundle uses must
extend the base.

## ESLint settings

- **`@typescript-eslint/no-extraneous-class`** rejects empty decorated module classes. The
  repo allows one relaxation, which `eslint.config.mjs` sets: `allowWithDecorator: true`. No
  other rule is relaxed or disabled, and no `eslint-disable` comments.
- **`local/no-type-import-injection`** (`eslint/no-type-import-injection.mjs`) reports a
  constructor parameter of a decorated class whose type was imported with `import type`, unless
  the parameter has a decorator of its own (`@Inject(token)`).
- **`@typescript-eslint/consistent-type-imports`**: with typed linting and both decorator
  options in the tsconfig, the rule skips files that contain decorators (since 2024), so it
  neither turns injected classes into `import type` nor catches it. `strictTypeChecked` does not
  include it.
- **`@typescript-eslint/unbound-method`**: pass methods to RxJS operators and callbacks as
  arrows (`map((e) => this.toCommand(e))`), not as `this.toCommand`.
- `strictTypeChecked`'s `no-unsafe-*` rules flag `any` that leaks from untyped Nest APIs
  (`useMocker` tokens, `Reflect.getMetadata`). Narrow with a type guard or a typed wrapper.

## TypeScript 7

TypeScript 7.0 (the Go port) is out and installs as `typescript`. It turns the options
deprecated in 6.0 into errors (for example `baseUrl`, `moduleResolution: classic`,
`target: es5`), keeps the 6.0 defaults (`strict: true`, `types: []`), and ships no JS API yet,
which typescript-eslint, `@nx/js/typescript` and Vite need. The repo stays on 6.0 as
`typescript`. TypeScript 7's `tsc` type-checks this code about six times faster and can be
added for the `typecheck` targets as the `nx` skill describes (`references/typescript.md`,
"TypeScript 7"). Whether it emits decorator metadata like 6.0 does not matter, because `tsc`
never emits here.
