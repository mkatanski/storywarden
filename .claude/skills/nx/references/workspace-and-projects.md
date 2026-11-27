# Workspace layout, projects and inferred tasks

Sources: nx.dev docs and nrwl/nx source at tag 24.1.0 (`kb/folder-structure`,
`reference/project-configuration`, `reference/nx-json`, `technologies/typescript/introduction`,
`technologies/eslint/introduction`, `technologies/test-tools/vitest/introduction`). Checked
2026-11-27.

## Contents

- Layout
- Root files
- Adding Nx to an existing repo
- How Nx finds projects
- `project.json` or `package.json`
- Project names
- Inferred tasks (plugins)
- Overriding an inferred target
- Inspecting projects and the graph

## Layout

Nx accepts any structure. The grouped layout fits this repo:

```
apps/       thin runnable programs: wiring, entry points, CLI parsing
libs/       nearly all code, grouped by scope (bounded context), plus shared libraries
```

Nx's guidance: most code in `libs/`, apps reduced to wiring. Its suggested library-type
vocabulary is `feature`, `ui`, `data-access` and `util`; this repo's types come from the spec
(see "This repo" in `SKILL.md`). `nx.json` still accepts `workspaceLayout: { appsDir, libsDir }`,
but generators take the directory you pass.

## Root files

- **`nx.json`**: plugins, `targetDefaults`, `namedInputs`, cache and daemon settings (see
  `tasks-caching-ci.md`). A new workspace gets:

  ```json
  {
    "$schema": "./node_modules/nx/schemas/nx-schema.json",
    "namedInputs": {
      "default": ["{projectRoot}/**/*", "sharedGlobals"],
      "production": ["default"],
      "sharedGlobals": []
    }
  }
  ```

  Plugin init generators add exclusions to `production` (Vitest adds spec files and
  `tsconfig.spec.json`, ESLint adds `eslint.config.mjs`).

- **Root `package.json`**: in a new workspace named `@<scope>/source`, `private: true`, with
  `workspaces` listing the project folders. The import scope generators use is derived from
  this name (`@storywarden/source` gives `@storywarden/...`).
- **`tsconfig.base.json` and root `tsconfig.json`**: see `typescript.md`.
- **`eslint.config.mjs`** at the root, extended by each project's own config.

## Adding Nx to an existing repo

- `npx nx@latest init` (flags: `--interactive`, `--nxCloud`, `--plugins skip|all|<list>`,
  `--cacheable build,test,lint`). Minimal mode creates `nx.json`, adds `nx` to devDependencies,
  adds `.nx/cache` and `.nx/workspace-data` to `.gitignore`, and adds `"nx": {}` to
  `package.json`, which turns the root into a project.
- `nx add <@nx/plugin>` installs a plugin at the workspace's Nx version and runs its init
  generator. For core plugins it rewrites `package.json` scripts to run the inferred tasks,
  unless you pass `--updatePackageScripts=false`.
- `nx import <source-repo> <destination-dir>` moves another repo in with its git history.
- `create-nx-workspace` is for new repos. When it detects an AI agent (`CLAUDECODE` set) it runs
  non-interactively, prints NDJSON and requires `--template`, for example
  `npx create-nx-workspace@latest myorg --template=nrwl/empty-template --nxCloud=skip --interactive=false`.
  `--workspaces` (default true) gives the TS solution setup; `--preset=apps` the legacy one.

## How Nx finds projects

- Every `package.json` matched by the root `workspaces` field (or `pnpm-workspace.yaml`) is a
  project. Exclude one with a `!path` glob.
- Every `project.json` is a project.
- Plugins create targets from config files (`vitest.config.mts`, `eslint.config.mjs`,
  `tsconfig.json`), but the folder must still contain a `package.json` or `project.json`.

A project's configuration is merged from three sources, each overriding the one before:
tasks inferred by plugins, then `nx.json` `targetDefaults`, then the project's own
`project.json` or `package.json` `"nx"` key.

## `project.json` or `package.json`

Both work and both support executors. Generators use `package.json` (the `"nx"` key) in a TS
solution setup and `project.json` otherwise (`--useProjectJson` overrides).

```jsonc
// libs/combat/package.json (TS solution setup)
{
  "name": "@storywarden/combat",
  "nx": { "tags": ["scope:combat", "type:feature"] }
}

// libs/combat/project.json (alternative)
{
  "name": "combat",
  "$schema": "../../node_modules/nx/schemas/project-schema.json",
  "sourceRoot": "libs/combat/src",
  "projectType": "library",
  "tags": ["scope:combat", "type:feature"],
  "targets": {}
}
```

`implicitDependencies` adds graph edges that imports do not show (an e2e project depending on
its app).

## Project names

- Precedence: `project.json` `name`, then `package.json` `nx.name`, then `package.json` `name`.
- Since Nx 24, a `project.json` without `name` keeps the name inferred from `package.json`
  (`@storywarden/combat`, not `combat`).
- In a TS solution setup, generators name the project after its import path unless you pass
  `--name`.
- A name is a valid npm package name or starts with a letter and has no `:`. Names are unique.

Use the name Nx reports (`nx show projects`) in commands: `nx test @storywarden/combat`.

## Inferred tasks (plugins)

Plugins in `nx.json` `plugins` read config files and create targets, so most projects need no
target configuration at all. Generators always register their plugin (the `addPlugin` option
is gone in Nx 24). Entries are a string or `{ plugin, options, include, exclude }`; when two
plugins create the same target name, the later entry wins.

```json
{
  "plugins": [
    {
      "plugin": "@nx/js/typescript",
      "options": {
        "typecheck": { "targetName": "typecheck" },
        "build": { "targetName": "build", "configName": "tsconfig.lib.json" }
      }
    },
    { "plugin": "@nx/eslint/plugin", "options": { "targetName": "lint" } },
    { "plugin": "@nx/vitest", "options": { "testTargetName": "test" } }
  ]
}
```

| Plugin               | Infers                                                                                                                                           | Notes                                                                                                                                                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@nx/js/typescript`  | `typecheck` for any project with a `tsconfig.json`; `build` when configured and the `package.json` entry points sit inside the tsconfig `outDir` | `compiler: 'tsc' \| 'tsgo'`. In a TS solution setup `typecheck` runs `tsc --build --emitDeclarationOnly` and depends on the dependencies' `typecheck`. Since Nx 24 it is the only typecheck provider. Opt a project out with `"nx": { "addTypecheckTarget": false }` in its `tsconfig.json` |
| `@nx/eslint/plugin`  | `lint` for any project covered by an ESLint config with files to lint                                                                            | options `targetName`, `extensions`, `cwd` (24.1). Cached                                                                                                                                                                                                                                    |
| `@nx/vitest`         | `test` from `vitest.config.*` (or `vite.config.*` with `test`)                                                                                   | see `testing.md`                                                                                                                                                                                                                                                                            |
| `@nx/webpack/plugin` | `build`, `serve`, ... from `webpack.config.js`                                                                                                   | what `@nx/nest:application` uses                                                                                                                                                                                                                                                            |

`targetDefaults` can target one plugin's tasks with the array form and a filter, for example
`"test": [{ "cache": true }, { "filter": { "plugin": "@nx/vitest" }, "inputs": ["default", "^production"] }]`.
The filter string must be the exact plugin id.

## Overriding an inferred target

Project configuration overrides inferred values. The spread token `"..."` (Nx 23+) merges
instead of replacing:

```json
{
  "targets": {
    "build": {
      "inputs": ["my-extra-input", "..."],
      "options": { "...": true, "outputPath": "dist/custom" }
    }
  }
}
```

The spread token works down to `options[x]` and `configurations[x][y]`. `tags` and
`implicitDependencies` always merge.

## Inspecting projects and the graph

```bash
nx show projects [--affected] [--type app|lib|e2e] [-p "libs/*"] [--with-target test] [--json]
nx show project @storywarden/combat [--json]   # the merged configuration with every inferred target
nx show target @storywarden/combat:test        # also: nx show target inputs|outputs <project>:<target>
nx graph [--file=graph.json] [--focus=<project>] [--affected] [--view tasks --targets=build]
```

When Nx detects an AI agent, `nx show project` prints JSON by default. Run `nx show project`
before editing a project's targets: most of them are inferred and do not appear in any file.
