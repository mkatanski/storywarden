# Tags and `@nx/enforce-module-boundaries`

Sources: nx.dev `features/enforce-module-boundaries`, `kb/enforce-module-boundaries`,
`kb/dependency-checks`, `kb/configuring-eslint-with-typescript`; nrwl/nx 24.1.0 source
(`packages/eslint-plugin/src/rules/enforce-module-boundaries.ts`,
`packages/eslint-plugin/src/flat-configs/typescript.ts`). Checked 2026-11-27.

## Contents

- Tags
- The rule in a flat config
- Rule options
- Tag matching
- Combining with typescript-eslint `strictTypeChecked`
- Layers inside one library
- `@nx/dependency-checks`
- Mapping this repo's current boundaries

## Tags

Tags are free-form strings on a project: `project.json` `"tags": [...]` or `package.json`
`"nx": { "tags": [...] }`. Generators take `--tags "scope:combat,type:feature"`. Use two
dimensions so constraints stay short:

- `scope:<context>`: which bounded context owns the project (`scope:combat`, `scope:shared`).
- `type:<kind>`: what kind of project it is. This repo uses `type:app`, `type:e2e`,
  `type:feature`, `type:core`, `type:shared`, `type:plugin` and `type:tooling`; the examples here
  follow it. The real tags and constraints are in `docs/architecture/nest-nx-target.md`, 1.4.

A project whose tags match no constraint cannot depend on any library ("A project without tags
matching at least one constraint cannot depend on any libraries"). A constraint with
`sourceTag: '*'` matches every project.

## The rule in a flat config

`nx add @nx/eslint-plugin` installs the plugin. The root `eslint.config.mjs`:

```js
import nx from '@nx/eslint-plugin';

export default [
  ...nx.configs['flat/base'], // registers the @nx plugin, ignores .nx
  ...nx.configs['flat/typescript'],
  ...nx.configs['flat/javascript'],
  { ignores: ['**/dist', '**/out-tsc'] },
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allow: ['^.*/eslint(\\.base)?\\.config\\.[cm]?[jt]s$'],
          depConstraints: [
            // An illustration, not the repo's rules: the target spec (1.4) has those.
            {
              sourceTag: 'type:app',
              onlyDependOnLibsWithTags: ['type:feature', 'type:core', 'type:shared', 'type:plugin']
            },
            {
              sourceTag: 'type:feature',
              onlyDependOnLibsWithTags: ['type:feature', 'type:core', 'type:shared']
            },
            { sourceTag: 'type:plugin', onlyDependOnLibsWithTags: ['type:feature', 'type:shared'] },
            { sourceTag: 'type:core', onlyDependOnLibsWithTags: ['type:core', 'type:shared'] },
            { sourceTag: 'type:shared', onlyDependOnLibsWithTags: ['type:shared'] },
            // core, shared and plugin libraries carry scope:shared in this example
            {
              sourceTag: 'scope:combat',
              onlyDependOnLibsWithTags: [
                'scope:combat',
                'scope:characters',
                'scope:audit',
                'scope:shared'
              ]
            }
          ]
        }
      ]
    }
  }
];
```

A project's own `eslint.config.mjs` extends the root: `import baseConfig from '../../eslint.config.mjs'; export default [...baseConfig];`.

Besides the tag rules, the rule always reports: relative or absolute-path imports that cross
into another project, imports of apps and of e2e projects, circular dependencies between
projects (with the file chain), a project importing itself through its own alias, static
imports of lazy-loaded libraries, and (with `enforceBuildableLibDependency`) a buildable library
importing a non-buildable one.

It does not check deep imports into another library (`@storywarden/combat/src/...`). In the TS
solution setup the library's `exports` field blocks them at resolution; with path aliases, add
a `no-restricted-imports` pattern.

## Rule options

All default to `false` or `[]`, except `buildTargets`, which defaults to `['build']`.

| Option                               | Effect                                                      |
| ------------------------------------ | ----------------------------------------------------------- |
| `depConstraints`                     | the tag rules (below)                                       |
| `allow`                              | import paths (regex strings) exempt from the rule           |
| `enforceBuildableLibDependency`      | buildable libraries may import only buildable libraries     |
| `allowCircularSelfDependency`        | allow a project to import itself through its own alias      |
| `ignoredCircularDependencies`        | `[['a', 'b']]` pairs whose cycle is tolerated (`*` allowed) |
| `checkDynamicDependenciesExceptions` | lazy-loaded imports that still count as dependencies        |
| `banTransitiveDependencies`          | forbid importing packages that are not direct dependencies  |
| `checkNestedExternalImports`         | apply `bannedExternalImports` to nested paths too           |
| `buildTargets`                       | target names that make a library buildable                  |

Each `depConstraints` entry has `sourceTag` **or** `allSourceTags` (the project must carry all of
them), plus any of:

- `onlyDependOnLibsWithTags`: allowed target tags;
- `notDependOnLibsWithTags`: forbidden target tags (also checked transitively);
- `allowedExternalImports` / `bannedExternalImports`: npm packages, globs allowed
  (`{ sourceTag: 'type:domain', bannedExternalImports: ['drizzle-orm', '@nestjs/*'] }`).

When several constraints match a project, all of them apply.

## Tag matching

In `sourceTag`, `onlyDependOnLibsWithTags` and the others a tag can be:

- `*`: anything, including untagged projects;
- an exact string: `scope:combat`;
- a glob: `scope:*`;
- a regex in slashes: `/^scope:(combat|checks)$/`.

## Combining with typescript-eslint `strictTypeChecked`

- `nx.configs['flat/typescript']` extends `eslint.configs.recommended` and
  `tseslint.configs.recommended` for TS files, sets `parserOptions.tsconfigRootDir` (no
  `projectService`), downgrades a few rules to warnings (`no-explicit-any`, `no-unused-vars`)
  and turns `no-require-imports` off. It also appends `eslint-config-prettier` when `prettier`
  and `eslint-config-prettier` are installed.
- This repo lints with `strictTypeChecked` and relaxes nothing beyond
  `no-extraneous-class` with `allowWithDecorator`. So either put the repo's own
  `tseslint.configs.strictTypeChecked` block (with `projectService: true` and
  `tsconfigRootDir: import.meta.dirname`) **after** the Nx blocks so its severities win, or use
  only `nx.configs['flat/base']` and keep the repo's existing typescript-eslint setup. Check the
  final severities with `npx eslint --print-config <file>`.
- Generators accept `--enableTypedLinting`; `setParserOptionsProject` was removed in Nx 24.

## Layers inside one library

`@nx/enforce-module-boundaries` works between projects. It does not see `application/`,
`domain/`, `infrastructure/` and `presenters/` inside one library. Options:

- one library per layer (`libs/combat/domain`, `libs/combat/application`, ...) with `type:`
  tags, so the Nx rule enforces the layers too, at the cost of four times as many projects;
- one library per context, with layer rules from another lint rule (for example
  `no-restricted-imports` patterns per folder, or the repo's existing `eslint/boundaries.mjs`
  approach adapted to the new paths);
- review only.

This repo uses one library per context with a generated `no-restricted-imports` layer rule,
`eslint/layers.mjs` (target spec, 1.3 and 1.6).

## `@nx/dependency-checks`

For buildable or publishable libraries: lints each `package.json` against the imports the
code really uses (missing, obsolete, version mismatches).

```js
import jsoncParser from 'jsonc-eslint-parser';

export default [
  {
    files: ['**/*.json'],
    languageOptions: { parser: jsoncParser },
    rules: {
      '@nx/dependency-checks': [
        'error',
        {
          ignoredFiles: ['{projectRoot}/vitest.config.{js,ts,mjs,mts}'],
          useLocalPathsForWorkspaceDependencies: true
        }
      ]
    }
  }
];
```

Not needed while every library is non-buildable and nothing is published.

## Mapping this repo's current boundaries

Before the move, `eslint/boundaries.mjs` (`LAYER_RULES`, `DOMAIN_ALLOWLIST`, `APPS`, `PLUGINS`)
and `tests/architecture/` enforced the import rules of the old `src/` layout, documented in
`docs/architecture/invariants.md`; SW-75 switched them off and deleted the specs.
With one library per context (target spec, 1.3), each allowlist entry
maps to a `depConstraints` entry on `scope:` tags (a domain-to-domain dependency is one tag in
`onlyDependOnLibsWithTags`), apps get `type:app`, and the plugin library gets `type:plugin`,
which only `game-systems` may depend on (target spec, 2.4). The rule's built-in cycle check covers cycles
between projects; rules inside one library (layers) still need their own rule. Change the
constraints and `docs/architecture/invariants.md` together.
