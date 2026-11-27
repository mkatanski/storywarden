# Generators

Sources: generator `schema.json` files and sources in nrwl/nx 24.1.0 (`packages/nest`,
`packages/js`, `packages/node`), nx.dev `technologies/node/nest/introduction`,
`reference/deprecated/as-provided-vs-derived`. Checked 2026-11-27.

## Contents

- Rules for every generator
- `@nx/nest`
- `@nx/js:library`
- `@nx/node:application`
- After generating

## Rules for every generator

- The first positional argument is the **directory**, used as the project root as given:
  `nx g @nx/nest:lib libs/combat`. `--name` is optional. The old `--directory` plus "derived"
  naming and `--project-name-and-root-format` are gone (Nx 20).
- `--dry-run` (`-d`) shows the files without writing them. Use it first.
- `nx list @nx/nest` lists a plugin's generators; `nx g @nx/nest:lib --help` lists options.
- Common options: `--tags "scope:combat,type:feature"`, `--linter eslint|oxlint|none`,
  `--formatter prettier|oxfmt|none`, `--unitTestRunner`, `--useProjectJson`,
  `--enableTypedLinting`, `--skipFormat`, `--no-interactive`.
- **Pass every option explicitly.** When Nx detects an AI agent it runs non-interactively and
  falls back to defaults that differ by generator and setup: `@nx/nest:app` and `:lib` default
  `--unitTestRunner` to `none`, and `@nx/js:lib` to `none` in a TS solution setup and `jest` in
  a legacy one.
- Generators register their inference plugin in `nx.json` automatically.
- Generated code follows Nx's defaults, not this repo's rules: check import suffixes (the
  repo imports without `.js`), file names, `strict` settings and the test runner, and fix them
  before committing.

## `@nx/nest`

Generators: `application` (`app`), `library` (`lib`), `class`, `controller`, `decorator`,
`filter`, `gateway`, `guard`, `interceptor`, `interface`, `middleware`, `module`, `pipe`,
`provider`, `resolver`, `resource`, `service`. Peer range `@nestjs/core >=10 <13`. Nx 24.1
installs NestJS 12 by default.

### `nx g @nx/nest:app apps/mcp-server`

| Option                        | Values                   | Default                              |
| ----------------------------- | ------------------------ | ------------------------------------ |
| `--unitTestRunner`            | `jest`, `vitest`, `none` | `none` from the CLI (schema default) |
| `--e2eTestRunner`             | `jest`, `none`           | `jest`                               |
| `--strict`                    | boolean                  | **false** for apps                   |
| `--tags`, `--frontendProject` |                          |                                      |

- **Always pass `--unitTestRunner`.** From the CLI an omitted option takes the schema default,
  `none`, in agent mode too. Only when another generator calls this one in code without the
  option does it fall back to `vitest` on NestJS 12 and `jest` on 11.
- No `--bundler` option: the app is built with webpack (`webpack.config.js` using
  `NxAppWebpackPlugin({ target: 'node', compiler: 'tsc', ... })`, inferred by
  `@nx/webpack/plugin`). The plugin's `compiler` also accepts `swc` and `babel`; whether `swc`
  keeps Nest's decorator metadata there is not documented by Nx.
- `serve` is an explicit target on the `@nx/js:node` executor (`buildTarget: <app>:build`,
  `continuous: true`, `readyWhen: { signal: true }`).
- The app's tsconfig gets `experimentalDecorators` and `emitDecoratorMetadata`. Its
  `package.json` has no `"type": "module"`, so it is CommonJS with extensionless imports.
- Vitest with Nest needs **Vite 8 or later** (the generator refuses older Vite): Vite 8's Oxc
  transform emits decorator metadata, esbuild in Vite 7 and older does not.
- With `--unitTestRunner=jest` on NestJS 12, Nx installs Jest 30 and sets
  `NODE_OPTIONS=--experimental-vm-modules`; Jest can load the ESM-only Nest 12 only on
  Node 24.9 or later.
- `@nestjs/schematics` 12 needs TypeScript 6; the generator upgrades `typescript` if needed.

The repo's apps are a terminal app, a stdio MCP server and a CLI, none of them HTTP. The
generated app (an HTTP server with a controller) is a starting point to strip, not a template
to keep.

### `nx g @nx/nest:lib libs/combat`

| Option                                  | Default                  | Notes                                                                 |
| --------------------------------------- | ------------------------ | --------------------------------------------------------------------- |
| `--buildable` / `--publishable`         | false                    | not buildable means it is compiled as part of the app that imports it |
| `--importPath`                          | from the workspace scope | e.g. `@storywarden/combat`                                            |
| `--unitTestRunner`                      | `none` from the CLI      | always pass it, as for apps                                           |
| `--testEnvironment`                     | `node`                   |                                                                       |
| `--strict`                              | **true**                 |                                                                       |
| `--global`, `--service`, `--controller` | false                    | add `@Global()`, a service, a controller                              |
| `--tags`                                |                          |                                                                       |

It delegates to `@nx/js:library` with `bundler: 'none'` (or `tsc` when buildable).

### File generators

They take a path, not `--project`:

```bash
nx g @nx/nest:service libs/combat/src/application/combat --dry-run
nx g @nx/nest:module libs/combat/src/combat --dry-run
nx g @nx/nest:resource apps/api/src/app/orders --type rest --crud
```

Their `--unitTestRunner` (default `jest`) only decides whether a spec file is written. The
generated suffixes match the Nest CLI (`*.service.ts`, `*.module.ts`, ...); CQRS files
(commands, handlers, events) have no generator, so write them by hand following the `nestjs`
skill.

## `@nx/js:library`

`nx g @nx/js:lib libs/shared --bundler none --unitTestRunner vitest --tags "scope:shared,type:shared"`

- `--bundler swc|tsc|rollup|vite|esbuild|none`, default `tsc` (buildable). `none` = not buildable.
- `--unitTestRunner none|jest|vitest` (pass it; see the default trap above).
- `--publishable` sets up `nx release`; `--importPath`, `--strict` (default true), `--minimal`.
- In a TS solution setup with `tsc` or `swc` it writes `"type": "module"`,
  `main: ./dist/index.js` and an `exports` map with the custom condition.

## `@nx/node:application`

- `--framework express|fastify|koa|nest|none` (default `none`).
- `--bundler tsc|rolldown|esbuild|webpack`: default `tsc` in a TS solution setup, `rolldown`
  otherwise. rolldown 1.3 emits decorator metadata: Oxc reads `experimentalDecorators` and
  `emitDecoratorMetadata` from the tsconfig (or `transform.decorator`) and agrees with SWC on
  every case the spike tried. It needs `output.keepNames: true` for Nest and CQRS, and its Oxc
  helpers (`@oxc-project/runtime`) must be bundled, not external. esbuild drops the metadata.
  `--framework nest` ignores `--bundler` and writes the webpack app of `@nx/nest:application`.
- `--unitTestRunner jest|vitest|none`, `--e2eTestRunner jest|vitest|none`, `--port`, `--docker`.
- Non-webpack apps get `serve` inferred by `@nx/js/node` from a header in `src/main.ts`, and it
  runs `node --watch src/main.ts` (Node 22.18+):

  ```ts
  #!/usr/bin/env node
  // @nx-target-name: serve
  ```

  Those apps are ESM and import `./x.ts` with `rewriteRelativeImportExtensions`. Node's type
  stripping cannot run this repo's code (decorators and parameter properties), so the repo's
  apps run from their bundles; `@nx/rolldown/plugin` itself infers only `build`.

## After generating

1. `nx show project <name> --json`: check the inferred targets.
2. Fix what the repo's rules require (import suffixes, tags, strictness, file names).
3. `nx sync` (TS solution setup) and `npm install` (new workspace dependency).
4. `nx run-many -t lint test typecheck -p <name>`.
