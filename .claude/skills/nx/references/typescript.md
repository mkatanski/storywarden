# TypeScript setup: project references and workspaces, or path aliases

Sources: nx.dev `technologies/typescript/introduction`, `kb/typescript-project-linking`,
`kb/switch-to-workspaces-project-references`, `kb/typescript-7`; nrwl/nx 24.1.0 source
(`packages/js/src/utils/typescript/ts-solution-setup.ts`, the `@nx/js` init templates).
Checked 2026-11-27.

This repo uses the TS solution setup with ESM and bundler resolution (`docs/architecture/design.md`, section 10,
which takes the archived toolchain spike's decisions). This file lays out both setups and their
consequences.

## Contents

- The two setups
- How generators decide which setup a workspace has
- TS solution setup: files
- TS solution setup: linking libraries
- Legacy setup: path aliases
- Module resolution and import suffixes
- `nx sync`
- `tsc --build` and the Nx cache
- TypeScript 7

## The two setups

|                        | TS solution setup (default since Nx 20)                                                  | Legacy path aliases                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| How a library is found | package-manager workspaces: `node_modules/@scope/lib` symlink + `package.json` `exports` | `compilerOptions.paths` in `tsconfig.base.json`                     |
| Type-checking          | TypeScript project references, `tsc --build`, incremental per project                    | one program per project, each re-checking its dependencies' sources |
| Dependencies           | each consumer lists the library in its `package.json` (`"@scope/lib": "*"` with npm)     | none; any project can import any alias                              |
| Config upkeep          | `references` maintained by `nx sync`                                                     | `paths` entries added by generators                                 |
| New workspace flag     | `--workspaces` (default)                                                                 | `--preset=apps` or `--no-workspaces`                                |

Nx recommends the TS solution setup for new work: faster incremental type-checking, and the
dependency graph is explicit in `package.json` files.

## How generators decide which setup a workspace has

`isUsingTsSolutionSetup` is true only when all three hold:

1. package-manager workspaces are configured;
2. the root `tsconfig.json` extends `./tsconfig.base.json` and has empty `files` (or `include`);
3. `tsconfig.base.json` has `composite: true` and does not set `declaration: false`.

Generators create the solution setup themselves only when workspaces exist **and neither root
tsconfig exists**. This repo meets all three conditions, so generators run in solution mode; the root project type-checks the tooling with a separate `tsconfig.tools.json`,
which the solution file references.

## TS solution setup: files

```jsonc
// tsconfig.base.json (generated for the Node platform)
{
  "compilerOptions": {
    "composite": true,
    "declarationMap": true,
    "emitDeclarationOnly": true,
    "importHelpers": true,
    "isolatedModules": true,
    "lib": ["es2022"],
    "module": "nodenext",              // non-Node platforms get "esnext" + "moduleResolution": "bundler"
    "moduleResolution": "nodenext",
    "noEmitOnError": true,
    "noFallthroughCasesInSwitch": true,
    "noImplicitOverride": true,
    "noImplicitReturns": true,
    "noUnusedLocals": true,
    "skipLibCheck": true,
    "strict": true,
    "target": "es2022",
    "customConditions": ["@storywarden/source"]   // the root package name
  }
}

// tsconfig.json (root)
{ "extends": "./tsconfig.base.json", "compileOnSave": false, "files": [], "references": [] }
```

Per project:

- `tsconfig.json`: `files: []`, `references` to `./tsconfig.lib.json` (or `.app.json`) and
  `./tsconfig.spec.json`, plus the dependencies.
- `tsconfig.lib.json`: extends `../../tsconfig.base.json` directly, `include: ["src/**/*.ts"]`,
  excludes specs, and `references` to the dependencies' `tsconfig.lib.json`.
- `tsconfig.spec.json`: includes the specs and references `./tsconfig.lib.json`.
- Every `outDir` is unique.

For NestJS, the lib, app and spec tsconfigs also need `experimentalDecorators` and
`emitDecoratorMetadata` (the Nest generators add them; see the `nestjs` skill).

## TS solution setup: linking libraries

- Root `package.json`: `"workspaces": ["apps/*", "libs/*"]` (nested folders need `libs/*/*`).
- A consumer lists the library in its `package.json`: `"@storywarden/combat": "*"` with npm
  (`workspace:*` with pnpm, yarn, bun). Never add `nx`, `@nx/*`, `vitest` or `jest` to a project's
  `package.json`.
- A package name has at most one `/`: `@storywarden/combat` is fine, `@storywarden/libs/combat`
  is not.
- Run `npm install` after adding a library or a dependency so the symlink exists.

A non-buildable library points every condition at its source:

```json
{
  "name": "@storywarden/combat",
  "type": "module",
  "exports": {
    "./package.json": "./package.json",
    ".": {
      "@storywarden/source": "./src/index.ts",
      "types": "./src/index.ts",
      "import": "./src/index.ts",
      "default": "./src/index.ts"
    }
  }
}
```

A buildable library keeps the custom condition on `./src/index.ts` and points `import` and
`default` at `./dist/index.js`. The custom condition (`customConditions` in the tsconfig, and
`resolve.conditions` in Vite configs) lets tools read the source of a buildable dependency
instead of its build output. A second entry point (for example `./testing` for fakes) is
another key in `exports`.

## Legacy setup: path aliases

```jsonc
// tsconfig.base.json
{
  "compilerOptions": {
    "paths": { "@storywarden/combat": ["libs/combat/src/index.ts"] }
  }
}
```

- Library generators add the entries.
- A project-level `paths` replaces the root one; it does not merge.
- Runtime and tools need their own alias support (bundler aliases, Vite `resolve.tsconfigPaths`).
- `@nx/enforce-module-boundaries` works with both setups.

## Module resolution and import suffixes

| `moduleResolution` | Reads `exports` | Relative imports                                                                       |
| ------------------ | --------------- | -------------------------------------------------------------------------------------- |
| `nodenext`         | yes             | need `.js` suffixes in ESM files (`"type": "module"`); extensionless in CommonJS files |
| `bundler`          | yes             | extensionless allowed; a bundler or loader must resolve them at run time               |
| `node` / `node10`  | no              | deprecated in TS 6, error in TS 7                                                      |

Consequences for this repo, whose imports carry no `.js` suffix:

- Nx's TS-solution library generators write relative imports **with** `.js` under `nodenext`
  (`export * from './lib/foo.js'`). Remove the suffixes, and pick a resolution mode that allows
  that, when generating into this repo.
- `@nx/nest:application` generates a webpack-built CommonJS app (no `"type": "module"`), where
  extensionless imports work.
- `@nx/node:application` (non-webpack) generates ESM with `.ts` imports and
  `rewriteRelativeImportExtensions`.
- Remove `module`/`moduleResolution` overrides from spec and e2e tsconfigs to avoid TS5095.
- Common errors: TS6305 (output file not built from source) means the references are stale:
  run `nx sync`. TS2307 (cannot find module) is caused by `moduleResolution: node`, which
  cannot read `exports`, or by a missing `npm install` after linking a library.

## `nx sync`

The `@nx/js:typescript-sync` sync generator keeps every `references` list in step with the
project graph. Run `nx sync` after adding or removing a dependency between projects; CI runs
`nx sync:check` and fails when references are stale. When a task runs with stale references,
Nx prompts locally ("This will result in an error in CI"); `nx.json` `sync.applyChanges: true`
applies them without asking.

## `tsc --build` and the Nx cache

`tsc --build` skips a config whose outputs are newer than its inputs and whose direct references'
declarations did not change. Behind Nx that test can pass stale code: Nx restores cached outputs
with their original timestamps, a type re-exported through an unchanged declaration file goes
unseen, and a config that references only solution files never looks upstream. This repo lets
Nx's cache key decide instead: `targetDefaults.typecheck.options.command` in `nx.json` deletes
the project's `out-tsc/` (with `node -e`, which works in every shell) before
`tsc --build --emitDeclarationOnly`. `tsc -b --force` is not a substitute; it rebuilds every
referenced project too.

## TypeScript 7

`typescript@latest` is 7.0, the Go port, which has no JS API. Nx 24.1's peer range is
`^5.8.0 || ^6.0.0`, and `@nx/js/typescript`, Vite and typescript-eslint need the 6.0 API. Nx's
documented setup for workspaces that want TS 7's `tsc`:

```json
{
  "devDependencies": {
    "@typescript/native": "npm:typescript@^7.0.2",
    "typescript": "npm:@typescript/typescript6@^6.0.2"
  }
}
```

`@nx/js/typescript` can then use `compiler: 'tsgo'`. The Nest CLI and schematics need
TypeScript 6. The repo pins `typescript` to `~6.0.3` (`docs/architecture/design.md`, section 10).
