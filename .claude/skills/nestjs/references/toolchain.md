# Toolchain: module format, compilers, TypeScript and ESLint settings

Sources: docs.nestjs.com "Migration guide" (v12), "Recipes > SWC", "CLI > Workspaces";
typescript-eslint blog "Changes to consistent-type-imports with decorators"; TypeScript 7.0
release notes; `unplugin-swc` source. Checked 2026-11-27.

The toolchain spike (SW-73) decides the bundler, ESM or CommonJS, and SWC or `tsc` for this
repo. This file lists the facts and the options; it does not decide. When the spike lands,
replace the option tables with its decisions.

## Contents

- Facts that constrain every option
- Which compilers emit decorator metadata
- ESM or CommonJS
- Imports without the `.js` suffix
- Running code in development
- Bundling
- tsconfig settings
- ESLint settings
- TypeScript 7

## Facts that constrain every option

- **Nest 12 packages are ESM-only** (`"type": "module"`). A CommonJS app still runs on them
  through Node's `require(esm)`, which is unflagged from Node 20.19 and 22.12; Node 26 has it.
  The Nest CLI generators (`@nestjs/schematics`) need Node 22.22.3+, 24.15+ or 26+.
- **`nest new` asks for CommonJS or ESM.** ESM projects get Vitest, CommonJS projects Jest,
  and both get oxlint. This repo keeps ESLint with typescript-eslint `strictTypeChecked`.
- **Nest needs legacy decorators with metadata**: `experimentalDecorators` and
  `emitDecoratorMetadata`. TC39 standard decorators do not emit parameter types, so
  constructor injection by type does not work with them.
- **CQRS looks event handlers up by class name** (`on${event.constructor.name}`), so anything
  that renames classes breaks aggregates silently.
- **Legacy decorators are all or nothing.** `experimentalDecorators` switches every decorator
  in the compilation to legacy semantics. The repo's own `@Tool` decorator
  (`src/tools/tool-decorator.ts`) is a TC39 decorator (`ClassMethodDecoratorContext`) and must
  be rewritten as a legacy decorator (or replaced by `@nestjs/mcp`'s `@Tool`) in the same change
  that turns the option on.
- **The Nest CLI and schematics need TypeScript 6**, and typescript-eslint 8 supports
  TypeScript below 6.1. `npm i -D typescript` now installs 7.0, so pin the version.
- **`nest-commander` 3.21 is CommonJS** and loads the ESM-only Nest packages through
  `require(esm)`; see `cli-and-mcp.md` for its peer-dependency warning.

## Which compilers emit decorator metadata

| Tool                                               | `design:paramtypes` | Notes                                                                                                                                                               |
| -------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tsc` (TypeScript 5.x/6.x)                         | yes                 | slower, type-checks, no bundling                                                                                                                                    |
| SWC (`@swc/core`)                                  | yes                 | `jsc.parser.decorators`, `jsc.transform.legacyDecorator`, `jsc.transform.decoratorMetadata`; no type-checking                                                       |
| `unplugin-swc` (Vite / Vitest)                     | yes                 | derives the SWC options from the nearest tsconfig                                                                                                                   |
| Rspack `builtin:swc-loader`, `swc-loader`          | yes                 | SWC inside the bundler                                                                                                                                              |
| Vite 8+ (and Vitest on it), Oxc transform          | partly              | reads the decorator options from the tsconfig; class-typed parameters work, types it cannot compute become `Object`; Nx's Nest generators require Vite 8 for Vitest |
| esbuild, tsx, Vite 7 and older (esbuild transform) | no                  | injection by type silently yields `undefined`                                                                                                                       |

The Nest CLI's own builders are `tsc`, `swc` and `rspack` (the `webpack` flag is deprecated;
Nest CLI monorepos default to Rspack with `swc-loader`). In an Nx workspace the Nx executors
and inferred targets build instead of the Nest CLI: `@nx/nest:application` generates a
webpack build (`NxAppWebpackPlugin` with `compiler: 'tsc'`) and a CommonJS app with
extensionless imports (see the `nx` skill).

SWC compiles each file alone, so decorator metadata that names a class from a circular import
can hit the class before it is defined. The Nest SWC recipe's fix is a type wrapper,
`export type WrapperType<T> = T;`, used as the parameter type (`WrapperType<OtherService>`),
also on `forwardRef` injections.

## ESM or CommonJS

| Option                                                                  | What it means                                            | For                                                                   | Against                                                                                                  |
| ----------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| ESM (`"type": "module"`, `module`/`moduleResolution` `nodenext`)        | what `nest new` ESM generates and the Nest docs now show | native format of Nest 12, ink and most modern deps; top-level `await` | Node needs full relative specifiers (`./x.js`) unless a bundler resolves them                            |
| CommonJS (`module` `commonjs` or `nodenext` without `"type": "module"`) | Nest 12 loads through `require(esm)`                     | extensionless relative imports work in Node                           | `require(esm)` fails on ESM deps that use top-level `await`; against the direction of Nest and most deps |

## Imports without the `.js` suffix

The owner decided that imports carry no `.js` suffix. With ESM, Node cannot resolve
`./encounter` on its own, so one of these must hold:

1. **The apps are bundled** (`moduleResolution: "bundler"`): Rspack/webpack with SWC, or
   esbuild plus an SWC step for metadata. Libraries are compiled only as part of an app (or
   type-checked with `tsc --noEmit`).
2. **CommonJS output**, where Node resolves extensionless paths.
3. **A transpiler that rewrites specifiers** while compiling per file. Verify any such SWC or
   tsc option in the spike before relying on it; TypeScript's `rewriteRelativeImportExtensions`
   only rewrites `.ts` → `.js` and does not add missing extensions.

The Nest docs' examples use `.js` suffixes because they target plain `nodenext` ESM. Do not copy
the suffixes into this repo.

Nx's Nest app generator picks option 2 (CommonJS, webpack, `tsc`); Nx's plain Node app
generator picks native ESM with `.ts` imports and `rewriteRelativeImportExtensions`, which
means suffixes. Neither is a decision for this repo.

## Running code in development

- `tsx` (what the repo uses today) is esbuild-based: no metadata, so it cannot run Nest code
  that injects by type.
- Options: build then run (Nx `@nx/js:node` executor in watch mode, or `nest start --watch`
  outside Nx), or an SWC-based loader for Node (for example `@swc-node/register`; verify ESM
  support and options in the spike).

## Bundling

- Keep class names: esbuild `keepNames: true`, SWC `jsc.keepClassNames: true`, Terser
  `keep_classnames: true`. Needed for CQRS handler lookup and readable DI errors.
- Do not bundle native addons (`better-sqlite3`); keep them external.
- `reflect-metadata` is a peer dependency of `@nestjs/common` and `@nestjs/core`; install it,
  and make sure it loads once, before any decorated class (Nest's packages import it).

## tsconfig settings

Nest-relevant compiler options from the `nest new` ESM template:

```jsonc
{
  "compilerOptions": {
    "experimentalDecorators": true, // required
    "emitDecoratorMetadata": true, // required for injection by type
    "isolatedModules": true, // in the template; required by SWC-style per-file compilers
    "strict": true,
    "strictPropertyInitialization": false, // template default, for DTO and entity classes; the repo may keep it on
    "target": "ES2023",
    "module": "nodenext", // or "preserve"/"esnext" with "moduleResolution": "bundler" (spike)
    "moduleResolution": "nodenext",
    "skipLibCheck": true
  }
}
```

The spec files' tsconfig needs the same two decorator options, because `unplugin-swc` and
Vite 8's Oxc transform read them from there.

## ESLint settings

- **`@typescript-eslint/no-extraneous-class`** rejects empty decorated module classes. The
  owner allows one relaxation: `allowWithDecorator: true`. No other rule is relaxed or
  disabled, and no `eslint-disable` comments.

  ```js
  rules: {
    '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }]
  }
  ```

- **`@typescript-eslint/consistent-type-imports`**: with typed linting and both decorator
  options in the tsconfig, the rule skips files that contain decorators (since 2024), so it no
  longer turns injected classes into `import type`. Without typed linting, set
  `parserOptions.experimentalDecorators` and `parserOptions.emitDecoratorMetadata` to `true`.
- **`@typescript-eslint/unbound-method`**: pass methods to RxJS operators and callbacks as
  arrows (`map((e) => this.toCommand(e))`), not as `this.toCommand`.
- `strictTypeChecked`'s `no-unsafe-*` rules flag `any` that leaks from untyped Nest APIs
  (`useMocker` tokens, `Reflect.getMetadata`). Narrow with a type guard or a typed wrapper.

## TypeScript 7

TypeScript 7.0 (the Go port) is out and installs as `typescript`. It turns the options
deprecated in 6.0 into errors (for example `baseUrl`, `moduleResolution: classic`,
`target: es5`), keeps the 6.0 defaults (`strict: true`, `types: []`), and ships no JS API yet.
Tools that import the compiler API (typescript-eslint, `@nx/js/typescript`, Vite) need the 6.0
API. Nx documents this alias setup for workspaces that want TS 7's `tsc`:

```json
{
  "devDependencies": {
    "@typescript/native": "npm:typescript@^7.0.2",
    "typescript": "npm:@typescript/typescript6@^6.0.2"
  }
}
```

The Nest CLI and schematics require TypeScript 6. Whether TS 7's `tsc` emits legacy decorator
metadata exactly like 5.x and 6.x was not verified; the spike checks it before the repo moves
past TypeScript 5.9 (the version on `main` today).
