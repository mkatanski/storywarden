# Running tasks, caching, `nx affected`, CI and upgrades

Sources: nx.dev `reference/nx-json`, `features/ci-features/affected`,
`getting-started/setup-ci`, `concepts/sync-generators`, `kb/change-cache-location`,
`reference/deprecated/self-hosted-cache-packages`, `reference/telemetry`,
`features/automate-updating-dependencies`; nrwl/nx 24.1.0 source and release notes for 23.0,
24.0 and 24.1. Checked 2026-11-27.

## Contents

- Running tasks
- Output when an agent runs Nx
- `nx.json`: `targetDefaults` and `namedInputs`
- Caching
- `nx affected`
- Other `nx.json` settings
- CI on GitHub Actions without Nx Cloud
- Upgrading: `nx migrate` and `nx repair`

## Running tasks

```bash
nx <target> <project>                       # nx test @storywarden/combat
nx run <project>:<target>[:<configuration>]
nx run-many -t lint test typecheck build    # every project that has the target
nx run-many -t test -p @storywarden/combat @storywarden/checks
nx run-many -t test -p "tag:scope:combat" "libs/*" --exclude="*-e2e"
nx affected -t lint test typecheck build --base=origin/main --head=HEAD
```

Useful flags: `--parallel=<n>` (default 3), `--skip-nx-cache`, `--skipRemoteCache`,
`--nxBail`, `--excludeTaskDependencies`, `--skipSync`, `--graph` (show the task graph without
running), `-c <configuration>`, `--verbose`, `--outputStyle`.

Housekeeping:

- `nx reset` clears the cache and the workspace data and stops the daemon (`--onlyCache`,
  `--onlyDaemon`, `--onlyWorkspaceData`). Try it first when Nx reports stale projects or targets.
- The daemon watches files and keeps the project graph warm; it stops after three idle hours
  and is off in CI. `NX_DAEMON=false` disables it for one command. Sandboxed agents must be able
  to open its unix socket (`/tmp/.nx/<uid>/sockets` or `NX_SOCKET_DIR`).
- Root-level tasks (a script in the root `package.json`) need `"nx": {}` in that file.

## Output when an agent runs Nx

When Nx detects an AI agent (the `CLAUDECODE` / `CLAUDE_CODE` variables), the default output
style is `summary`: run counts plus one line per failing task with the path of the file that
holds its full output. Read that file, or rerun the one task with `--outputStyle=static` (or set
`NX_DEFAULT_OUTPUT_STYLE=static`) to see output inline. CI defaults to `static-failures-only`.

## `nx.json`: `targetDefaults` and `namedInputs`

```json
{
  "namedInputs": {
    "default": ["{projectRoot}/**/*", "sharedGlobals"],
    "production": [
      "default",
      "!{projectRoot}/**/?(*.)+(spec|test).[jt]s?(x)?(.snap)",
      "!{projectRoot}/tsconfig.spec.json",
      "!{projectRoot}/eslint.config.mjs"
    ],
    "sharedGlobals": ["{workspaceRoot}/.nvmrc"]
  },
  "targetDefaults": {
    "build": { "dependsOn": ["^build"], "inputs": ["production", "^production"], "cache": true },
    "typecheck": { "cache": true },
    "lint": { "cache": true },
    "test": [
      { "cache": true },
      { "filter": { "plugin": "@nx/vitest" }, "inputs": ["default", "^production"] }
    ]
  }
}
```

- `namedInputs` are reusable input sets. `default` is every file of the project;
  `production` drops tests and lint config so editing a spec does not invalidate builds;
  `sharedGlobals` lists root files that affect every task. `^production` means "the
  production inputs of my dependencies". Projects can override named inputs.
- `targetDefaults` keys are target names, globs, or executor ids. A value is an object, or an
  ordered array of entries with an optional `filter: { plugin | projects | executor }` (later
  entries win). An executor-keyed default beats a name-keyed one, and `cache` is read from the
  key that applies.
- `dependsOn`: `"^build"` = the dependencies' `build` first; `"build"` = this project's `build`
  first. Since Nx 24 the object forms `{ projects: 'self' | 'dependencies' }` are gone (`nx repair`
  rewrites them).
- A target cannot be both cached and `continuous` (a dev server, a watcher).

## Caching

- A task is cached when `cache: true` applies. Its hash covers the inputs (files, named inputs,
  environment variables, runtime values, external dependency versions) and the outputs are
  restored on a hit. Declare `outputs` for every task that writes files.
- Debug a cache miss with `nx show target inputs <project>:<target>` and
  `nx show target outputs <project>:<target>`.
- A spec that reads files outside its project needs them as inputs, or Nx replays a stale pass
  and `affected` skips it. `{workspaceRoot}/**/*` names every file: Nx's file map leaves out what
  `.gitignore` and `.nxignore` ignore, so it resolves to the files that
  `git ls-files --cached --others --exclude-standard` lists (checked on 2026-11-30 with
  `nx show target inputs`). `tools/architecture`'s `test` takes it for its forbidden-terms spec.
- **Location (Nx 23.2+)**: `~/.nx/<workspace-id>/cache`, shared by every checkout and git
  worktree of the same repo; entries are kept about a week. Setting `cacheDirectory` or
  `NX_CACHE_DIRECTORY` opts out. If `~/.nx` is not writable (a sandbox), Nx falls back to the
  checkout's `.nx/`.
- **The local cache is bound to the machine.** Each entry records the machine ID, and in CI Nx
  refuses entries it has no metadata for: a `~/.nx` restored by `actions/cache` on another
  runner gives "Nx found unrecognized artifacts in the cache directory and will not be able to
  use them" (nx.dev `troubleshooting/unknown-local-cache`). `NX_REJECT_UNKNOWN_LOCAL_CACHE=0`
  turns that check off, which is a security decision. This repo's CI has no Nx cache step yet;
  how CI reuses task results is undecided.
- `maxCacheSize` (default 10% of the disk, at most 10 GB; `0` = unlimited).
- The local cache is a database since Nx 21; `tasksRunnerOptions` and custom task runners no
  longer work.
- **Remote caches**: the self-hosted packages (`@nx/s3-cache`, `@nx/gcs-cache`,
  `@nx/azure-cache`, `@nx/shared-fs-cache`) were deprecated on 2026-05-21 after a cache-poisoning
  flaw (CVE-2025-36852) and get no patches. The options are Nx Cloud, a self-hosted server that
  implements Nx's cache OpenAPI spec (`NX_SELF_HOSTED_REMOTE_CACHE_SERVER`), or no remote cache.
  This repo has no remote cache.

## `nx affected`

`nx affected -t <targets>` runs only what a change between `--base` and `--head` (default base:
`defaultBase`, `main`) affects.

**Nx 24 changed what "affected" means.** It now selects individual tasks whose inputs changed,
not every task of a touched project. Consequences:

- A task without accurate `inputs` can be skipped wrongly. `dependsOn` alone does not make a
  task affected; declare inputs (and outputs) even for tasks you do not cache.
- Workspaces migrated from older Nx get `"affected": { "legacy": true }` (project-level);
  new workspaces do not.
- Lock-file changes affect every project by default
  (`pluginsConfig["@nx/js"].projectsAffectedByDependencyUpdates: "all"`).

Without `fetch-depth: 0` in CI checkouts, Nx cannot find the base commit.

## Other `nx.json` settings

| Key                   | Use                                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `plugins`             | inferred tasks (see `workspace-and-projects.md`)                                                                 |
| `defaultBase`         | base branch for `affected` (default `main`)                                                                      |
| `parallel`            | default parallel tasks (CLI default 3)                                                                           |
| `sync`                | `applyChanges`, `globalGenerators`, `disabledTaskSyncGenerators` (see `typescript.md`)                           |
| `useDaemonProcess`    | `false` turns the daemon off                                                                                     |
| `neverConnectToCloud` | `true` makes every attempt to connect to Nx Cloud fail; `NX_NO_CLOUD=true` per run                               |
| `analytics`           | `false` turns telemetry off; Nx asks on the first interactive run, and never collects in CI unless set to `true` |
| `migrate`             | defaults for `nx migrate` (commits, agentic mode)                                                                |
| `affected`            | `{ "legacy": true }` restores project-level affected                                                             |

## CI on GitHub Actions without Nx Cloud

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
      - uses: nrwl/nx-set-shas@v5 # sets NX_BASE to the last successful run on main
      - run: npx nx sync:check
      - run: npx prettier --check . # or: npx nx format:check
      - run: npx nx affected -t lint typecheck test build
```

- `nrwl/nx-set-shas@v5` (5.1.0, Node 24 runtime) finds the last commit on `main` whose workflow
  succeeded; inputs include `main-branch-name`, `workflow-id`, `fallback-sha` and
  `error-on-no-successful-workflow`.
- `nx sync:check` fails when TypeScript project references are stale; run it early.
- `nx format:check` runs the formatter Nx detects (oxfmt or Prettier). Plain
  `prettier --check .` is fine and checks every file, not only affected ones.
- For full runs (`push` to `main`, a nightly), use `nx run-many -t ...` instead of `affected`.
  Repo checks that are not tied to one project need a target on some project: this repo's
  module check over `systems/` is the `check-modules` target of `@storywarden/module-check`,
  with `{workspaceRoot}/systems/**/*` as an input. `.github/workflows/ci.yml` is the repo's
  version of this workflow: one task at a time (`--parallel=1`) on the 2-vCPU runner, and no
  cache step (see "The local cache is bound to the machine").
- `nx g @nx/workspace:ci-workflow --ci=github` generates a workflow, with Nx Cloud steps to strip.
- Nx Cloud (`nxCloudId`, `npx nx-cloud start-ci-run`, `start-workers`) adds remote cache and
  distribution; not used here.

## Upgrading: `nx migrate` and `nx repair`

```bash
nx migrate latest              # or a version; edits package.json, writes migrations.json
npm install
nx migrate --run-migrations    # applies code and config migrations
```

- Keep `nx` and every `@nx/*` package on the same version.
- Migrations can be code generators, prompts for an AI agent, or both. Run from an agent's
  terminal, `--run-migrations` hands prompt migrations to the agent and commits per migration;
  on the default branch it waits for `--create-commits` or `--no-create-commits`. In CI or
  with `--agentic=false`, prompt migrations are only listed.
- `--include=optional|all` also runs optional migrations (the NestJS 11 → 12 migration is
  optional).
- Delete `migrations.json` after the run (or keep it until old branches have merged).
- `nx repair` runs every migration of the `nx` package against the repo again; use it after
  bumping versions by hand.
- Nx 24 removed 35 executors that had inferred replacements (among them `@nx/webpack:webpack`,
  `@nx/vitest:test`, `@nx/eslint:lint`, `@nx/jest:jest`). `@nx/js:node`, `@nx/js:tsc` and
  `@nx/js:swc` remain. Copying a `project.json` from an old blog post that uses a removed
  executor fails; use the inferred target.
