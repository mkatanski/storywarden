# SW-52: Domain-Oriented `src/` Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move every file of `src/` and `tests/` into the approved layered, domain-oriented layout. Cross-folder imports use `#` aliases, and ESLint enforces the dependency direction and the domain allowlist. Behaviour does not change.

**Architecture:**
- One scripted move rewrites every import at once.
- A serial step splits the mixed type files.
- Three parallel agents fix the four remaining boundary violations in separate worktrees.
- A serial finish adds domain barrels, turns the boundary rules to errors, adds the architecture tests, and updates the docs.

**Tech Stack:** TypeScript (NodeNext), Node 26, tsx, Vitest 3, ESLint 10 flat config with typescript-eslint `strictTypeChecked`, Prettier. The codemod script runs from the session scratchpad, for example with ts-morph installed there.

**Spec:** `docs/superpowers/specs/2026-11-27-src-domain-layout-design.md`. Its file map, type-split table, dependency rules table and domain allowlist are authoritative. This plan does not repeat them.

## Global Constraints

- Structure only. No change a test can observe.
  - Test edits are limited to import specifiers, moved file locations, path strings that point into `src/`, and setup wiring that a boundary fix forces.
  - Assertions and expected values never change.
- `index.ts` files only re-export. No logic.
- No `any`, no `eslint-disable`, no weakened lint options.
- No new runtime dependencies. Dev dependencies only if a task says so; none does.
- Do not rename exported symbols.
- Aliases: one `package.json` `imports` entry per top-level folder of `src/` (`"#<folder>/*": "./src/<folder>/*"`). Specifiers keep `.js`, e.g. `#domains/cadence/index.js`.
- Imports inside one top-level folder, or inside one domain (`src/domains/<d>/`), stay relative. Everything else is an alias. Tests import source only through aliases.
- Commits carry no attribution trailer of any kind. Never push to `main`. One squash-merged PR for SW-52.
- Before relying on a Node, TypeScript, Vitest or ESLint feature, check its current docs with context7.
- CI set (run in bash, not zsh): `bash -c 'for c in "npm run format:check" "npm run lint" "npm run check" "npm test" "npm run module:check"; do $c || exit 1; done'`. While `.worktrees/` exist, use `./node_modules/.bin/vitest run --no-file-parallelism --exclude ".worktrees/**"` instead of `npm test`.

## Review Focus

1. **A boundary pattern that matches nothing**, so violations pass lint silently. Expected: every forbidden edge in the rules table and the allowlist produces a lint error. Pinned by `tests/architecture/boundaries.test.ts` in Task 4.
2. **The MCP server started by Codex from a working directory outside the repo** cannot resolve `#` imports. Expected: it serves tools. Pinned by a new stdio test in Task 1.
3. **A path-relative URL pointing at the old location after the move**: systems roots, `./migrations/`, the MCP server path, test fixture URLs. Expected: every rewritten `new URL(…)` target exists. Pinned by the codemod's existence report in Task 1, plus `module:check` and the stdio tests.
4. **A runtime import cycle introduced by a barrel** ("Cannot access … before initialization" at load). Expected: every entry point loads. Pinned by the architecture cycle test and a load smoke step in Task 4.
5. **Tests silently dropped by the move.** Expected: the same number of test files and tests as the baseline. Pinned by the count comparison in Tasks 1 and 5.

---

### Task 1: Scripted move

**Files:**
- Modify: `package.json` (add `imports`; scripts `dev` → `tsx src/entrypoints/cli.tsx`, `module:check` → `tsx src/entrypoints/module-check.ts`)
- Move: every file in the spec's file map, and every test per the test map below
- Delete: `src/content/studio-prompts.ts`
- Modify: `tests/support/mcp-stdio.ts` (`connectMcpClient` gains an optional `cwd`)
- Test: `tests/mcp/server-stdio.test.ts`

**Interfaces:**
- Produces:
  - The new tree.
  - The `#` aliases.
  - `connectMcpClient(launch: { command: string; args: string[] }, options?: { cwd?: string })`.
  - `src/shared/core-types.ts`, holding the unchanged contents of `src/core/types.ts` until Task 2.

**Test map** (my calls for the cases the spec left open). Folder rules apply recursively. The first matching row wins.

| From `tests/` | To `tests/` |
|---|---|
| `advancement-derived-state/{service,runtime-repair}.test.ts` | `domains/actors/advancement/` |
| `advancement-derived-state/{config-loader,dnd5e-srd-v1}.test.ts` | `system-modules/advancement-providers/` |
| `audit/**` | `domains/audit/**` |
| `cadence/**` | `domains/cadence/**` |
| `capabilities/types.test.ts` | `system-modules/capabilities.test.ts` |
| `character-state/**` | `domains/actors/state/**` |
| `characters/json-pointer.test.ts` | `shared/json-pointer.test.ts` |
| `characters/**` | `domains/actors/characters/**` |
| `config/**` | `infra/config/**` |
| `content/studio-service.test.ts` | `domains/campaign/drafts/studio-service.test.ts` |
| `core/**` | `shared/**` |
| `db/character-derived-state-repository.test.ts` | `domains/actors/advancement/` |
| `db/character-state-repositories.test.ts` | `domains/actors/state/` |
| `db/narrative-state-repositories.test.ts` | `domains/narrative/` |
| `db/progression-repositories.test.ts` | `domains/cadence/` |
| `db/**` (rest: `row-parsing`, `row-query`, `game-db/`) | `infra/db/**` |
| `engine/**`, `runtime/**` | `composition/**` |
| `entity-instantiation/**` | `domains/actors/encounter-entities/**` |
| `filesystem/**` | `infra/filesystem/**` |
| `gm/codex-gm.test.ts`, `providers/codex-sdk.test.ts` | `gm/adapters/codex/` |
| `memory/context-packet.test.ts` | `gm/context/` |
| `memory/event-log.test.ts` | `domains/audit/` |
| `modules/{examples,module-check,module-check-compendium,module-check-examples,module-check-linked-rules}.test.ts` | `module-authoring/` |
| `modules/support/module-check-fixtures.ts` | `module-authoring/support/` |
| `modules/dnd5e-basic/**` | `systems/dnd5e-basic/**` |
| `modules/**` (rest) | `system-modules/**` |
| `narrative-state/**` | `domains/narrative/**` |
| `owned-runtime-collections/**` | `domains/actors/owned-collections/**` |
| `policy/**` | `domains/campaign/policy/**` |
| `prompts/**` | `gm/prompts/**` |
| `resolution/**` | `domains/resolution/**` |
| `rules/**` | `domains/rules/**` |
| `runtime-subjects/types.test.ts` | `domains/actors/runtime-subject.test.ts` |
| `terminal/commands.test.ts` | `app/parse-command.test.ts` |
| `app/`, `e2e/`, `fixtures/`, `mcp/`, `support/`, `tools/`, `tui/` | unchanged |

**Codemod algorithm.** The specifiers are not determined by the map alone, so the rules are spelled out here:

1. Build `mapPath(oldPath): string` from the spec's file map plus the test map. It uses ordered prefix rules, most specific first, and works for files, folders and non-TS files (`migrations/*.sql`). It must cover every file under `src/` and `tests/`: fail on an unmapped `src/` file, and treat unmapped `tests/` paths as unchanged.
2. Move the files: `git mv` per file, creating folders as needed.
3. For every `.ts`/`.tsx` file in `src/` and `tests/`, at its new path, collect string literals in four places:
   - `import … from`, `export … from`, `import type … from`
   - `import(…)`
   - `vi.mock(…)`
   - `new URL(…, import.meta.url)`
4. For each relative literal:
   - Resolve it against the file's old path. For `.js` specifiers the target is the `.ts` or `.tsx` file.
   - Map the target with `mapPath`.
5. Write the new literal:
   - **Module specifiers in `src/`:** relative (keeping `.js`) when source and target share a unit. A unit is `domains/<d>` for domain files and the top-level folder otherwise. Different units get an alias, `#<top>/<path>.js`.
   - **Module specifiers in `tests/`:** an alias when the target is in `src/`, relative when the target is in `tests/`.
   - **`new URL` literals:** always relative, keeping a trailing `/`.
6. Print every rewritten `new URL` with whether its target exists on disk.

Imports inside `src/` that were already relative within the same unit come out unchanged in meaning.

- [ ] **Step 1: Set SW-52 to In Progress in Linear, and record the baseline**

Run: `npm test 2>&1 | tail -5`. Note the "Test Files" and "Tests" counts (expected: all passing). Also run `find src tests -name '*.ts' -o -name '*.tsx' | wc -l` and note the result.

- [ ] **Step 2: Add the outside-cwd stdio test**

In `tests/mcp/server-stdio.test.ts`, add `it('serves tools when launched from a working directory outside the repository')`:
- It launches the server with the same launch config the existing tests use, and `{ cwd: <a fresh fs.mkdtemp under os.tmpdir()> }`.
- It calls the same first tool the existing happy-path test calls.
- It expects the same successful result.

Extend `connectMcpClient` with `options?: { cwd?: string }` and pass `cwd` to `StdioClientTransport`.

- [ ] **Step 3: Run it**

Run: `./node_modules/.bin/vitest run tests/mcp/server-stdio.test.ts`
Expected: PASS. It guards the move; nothing in the code changes yet.

- [ ] **Step 4: Check the docs, then add the `imports` map**

Check Node subpath imports and TypeScript NodeNext `imports` support with context7. Add the twelve entries:

`#entrypoints/*`, `#tui/*`, `#app/*`, `#gm/*`, `#mcp/*`, `#tools/*`, `#composition/*`, `#module-authoring/*`, `#system-modules/*`, `#domains/*`, `#infra/*`, `#shared/*`

Each maps to `./src/<folder>/*`.

- [ ] **Step 5: Write and run the codemod**

Write the codemod as described above in the scratchpad, and run it on the branch. Then delete `src/content/studio-prompts.ts` and update the two `package.json` scripts.

Expected:
- `git status` shows renames.
- No file is left under the old `src/` folders (`find src/core src/db src/engine src/memory src/modules src/runtime -type f` prints nothing).
- Every reported `new URL` target exists.

- [ ] **Step 6: Find path strings the codemod could not see**

Run: `grep -rn "src/" tests package.json .github eslint.config.mjs vitest.config.ts | grep -v "from '#"`
Expected: only `'src/mcp/server.ts'` in `tests/gm/adapters/codex/codex-gm.test.ts` (still correct until Task 3c) and the `eslint.config.mjs` `files` glob. Fix anything else.

- [ ] **Step 7: Run the CI set and compare the counts**

Expected:
- All green.
- "Test Files" and "Tests" equal the Step 1 baseline plus the one test from Step 2.
- File count equals the Step 1 count, minus `studio-prompts.ts`.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "refactor: move src and tests into the domain-oriented layout with # import aliases (SW-52)"
```

---

### Task 2: Type splits

**Files:**
- Delete: `src/shared/core-types.ts`
- Create:
  - `src/domains/campaign/types.ts`
  - `src/domains/campaign/sessions/types.ts`
  - `src/infra/config/types.ts`
  - `src/shared/visibility.ts`
- Modify:
  - `src/domains/actors/characters/types.ts`
  - `src/system-modules/capabilities.ts`
  - `src/domains/rules/types.ts`
  - `src/domains/actors/advancement/types.ts`
  - `src/domains/actors/encounter-entities/types.ts`
  - `src/domains/audit/types.ts`
  - `src/gm/types.ts`
  - `src/domains/campaign/policy/types.ts`
  - every importer of a moved declaration

**Interfaces:**
- Produces each declaration at the destination given in the spec's "Type splits" table, under its current name. Placement decisions within that table:
  - `packScopedRefSchema` and `PackScopedRef` go into `src/domains/rules/types.ts`.
  - The advancement state and derived output schemas go into `src/domains/actors/advancement/types.ts`.
  - `entityBlueprintRefSchema` goes into `src/domains/actors/encounter-entities/types.ts` as `packScopedRefSchema` imported from `#domains/rules/types.js`.
- Each new file that needs `definitionIdSchema` declares its own private `const definitionIdSchema = z.string().trim().min(1);`. That is the existing pattern in four files.
- `gm/types.ts` imports `GmPolicySummary` and `GmEnginePolicy` from `#domains/campaign/policy/types.js`. `gm/` does not re-export them, so importers switch to the new path.

- [ ] **Step 1: Move each declaration and update its importers.** Use the language server's "move to file" action or the codemod's specifier logic. No declaration body changes.
- [ ] **Step 2: Verify that nothing still imports from removed names**

Run: `npm run check && npm run lint && grep -rn "core-types" src tests`
Expected: clean; the grep prints nothing.

- [ ] **Step 3: Run the CI set.** Expected: green, same counts as at the end of Task 1.
- [ ] **Step 4: Commit:** `refactor: split mixed type files into their owning folders (SW-52)`

---

### Task 3: Boundary rules at warn level, then three parallel fixes

**Files:**
- Create: `eslint/boundaries.mjs` and `eslint/boundaries.d.mts`
- Modify: `eslint.config.mjs`

**Interfaces:**
- Produces: `boundaries.mjs` exports `buildBoundaryConfigs(options: { severity: 'warn' | 'error'; requireDomainIndex: boolean }): FlatConfig[]`, plus the two tables `LAYER_RULES` and `DOMAIN_ALLOWLIST` copied from the spec. `boundaries.d.mts` types the exports, so TypeScript tests can import them.

How the configs are built:
- **One block per top-level folder** (`files: ['src/<folder>/**/*.{ts,tsx}']`, except `domains`), **one per domain** (`files: ['src/domains/<d>/**/*.{ts,tsx}']`), and **one for tests** (`files: ['tests/**/*.{ts,tsx}']`). The blocks are disjoint, so each file gets exactly one `no-restricted-imports` setting.
- **Forbidden layer:** a pattern with `regex: '^#(<forbidden folders>)/'` and a message naming the rule.
- **Domain blocks:** additionally forbid `#domains/<x>/` for every domain not in the block's allowlist, and not the block's own domain.
- **Relative escape:** forbid `regex: '^(\\.\\./)+(<all top-level folder names>)/'` in every `src` block. Domain blocks also forbid `^(\\.\\./)+(<other domain names>)/`.
- **Tests block:** forbid `^(\\.\\./)+src/`.
- **With `requireDomainIndex: true`:** non-domain blocks also forbid `^#domains/[^/]+/(?!index\\.js$)`. Domain blocks forbid `^#domains/<allowed>/(?!index\\.js$)`.

- [ ] **Step 1: Check the docs and wire the warn level.** Check ESLint 10 `no-restricted-imports` `patterns[].regex` with context7. Add `...buildBoundaryConfigs({ severity: 'warn', requireDomainIndex: false })` to `eslint.config.mjs`.
- [ ] **Step 2: Run the report**

Run: `npx eslint src 2>&1 | grep -B1 no-restricted-imports`
Expected: exactly three warnings. They match violations 1–3 in the spec under "Known boundary violations":
- `domains/actors/advancement/service.ts` → `#system-modules/…`
- `domains/rules/rules-pack.ts` → `#system-modules/…`
- `system-modules/examples.ts` → `#module-authoring/…`

Violation 4 (the MCP entry point) is a structure fix with no lint warning; Task 3c handles it. Any other warning goes to the agent whose files it touches.

- [ ] **Step 3: Confirm the domain allowlist against real imports.** Delete each allowlist entry that no import uses. Every remaining entry must be used.
- [ ] **Step 4: Run the CI set and commit:** `build: report import boundary violations as warnings (SW-52)`
- [ ] **Step 5: Dispatch three agents in parallel**

Set up each agent:
- A worktree: `git worktree add .worktrees/sw52-<x> -b sw52/<x> <project branch>`.
- A `node_modules` symlink: `ln -s ../../node_modules .worktrees/sw52-<x>/node_modules`.
- A shared brief in the scratchpad containing the Global Constraints above and the agent's task text below.

Each agent runs the CI set in its worktree and commits there. Merge each branch into the project branch as it finishes. First test each pair with `git merge-tree --write-tree`.

#### Task 3a (agent `actors-rules`): advancement providers and rules pack

**Files:**
- `src/domains/actors/advancement/service.ts`
- a new `src/domains/actors/advancement/resolve-provider.ts`
- `src/system-modules/advancement-providers/provider-registry.ts`
- `src/composition/campaign-runtime.ts`
- `src/domains/rules/rules-pack.ts`
- tests that call `createAdvancementDerivedStateService` without `providers`: `tests/domains/actors/characters/service.test.ts` around lines 730 and 826, and any in `tests/domains/actors/advancement/service.test.ts`

**Interfaces:**
- `resolveAdvancementDerivedStateProviderFrom(id: string, providers: Partial<Record<string, RegisteredAdvancementDerivedStateProvider>>): RegisteredAdvancementDerivedStateProvider` in the domain. It throws `Unknown advancement-derived-state provider: ${id}`, unchanged.
- `createAdvancementDerivedStateService(input: { system; repo; providers: Partial<Record<string, RegisteredAdvancementDerivedStateProvider>>; now?: () => string })`. `providers` is now required, and the service uses the domain resolver.
- The registry exports `builtInAdvancementDerivedStateProviders` (today's private map, same `Partial<Record<…>>` type). `resolveAdvancementDerivedStateProvider` and `hasAdvancementDerivedStateProvider` keep their signatures and behaviour. The first delegates to the domain resolver.
- `composition/campaign-runtime.ts` passes `builtInAdvancementDerivedStateProviders` to the service.
- `createRulesPackFromModule(input: RulesPackSource): RulesPack`, where `RulesPackSource` is declared in `rules-pack.ts` with only the fields the function reads. `LoadedSystemModule` stays assignable to it, so the call in `composition/` does not change.

- [ ] Steps:
  - Make the changes.
  - The tests listed under Files pass `providers: builtInAdvancementDerivedStateProviders` explicitly.
  - Run the CI set. Expected: green, and no boundary warning in these files.
  - Commit `refactor: inject advancement providers and narrow the rules pack input (SW-52)`.

#### Task 3b (agent `examples`): split the example runner

**Files:**
- `src/system-modules/examples.ts`
- a new `src/module-authoring/examples.ts`
- `src/module-authoring/checker.ts` if it needs the runner
- tests that import `runModuleExamples`: `tests/module-authoring/examples.test.ts`, `tests/systems/dnd5e-basic/authoring-examples.test.ts`

**Interfaces:**
- `src/system-modules/examples.ts` re-exports the static API only: the `ModuleExample`, `ModuleExampleEntry` and `ModuleExampleRunResult` types, `loadModuleExampleEntries`, `loadModuleExamples` and `validateModuleExamples`.
- `src/module-authoring/examples.ts` re-exports `runModuleExamples` from `./examples/runner.js`.
- Both files keep the authoring-only comment.

- [ ] Steps:
  - Make the changes.
  - Update the two tests' imports.
  - Run the CI set. Expected: green, and no boundary warning in `system-modules/`.
  - Commit `refactor: move the example runner entry point to module-authoring (SW-52)`.

#### Task 3c (agent `mcp-entry`): MCP entry point

**Files:**
- `src/mcp/server.ts`
- a new `src/entrypoints/mcp-server.ts`
- `src/gm/adapters/codex/codex-gm.ts` (`MCP_SERVER_PATH` only)
- `tests/mcp/server.test.ts`
- `tests/gm/adapters/codex/codex-gm.test.ts`

**Interfaces:**
- `src/mcp/server.ts` keeps `startMcpServer`, `buildReply` and its schema re-exports. It also exports the options type as `McpServerOptions`, a new export for today's private `CliOptions`.
- `src/entrypoints/mcp-server.ts` holds `parseArgs(argv: string[]): McpServerOptions` and the `main` guard that calls `startMcpServer`. The error handling is unchanged.
- `MCP_SERVER_PATH` points at `src/entrypoints/mcp-server.ts`.
- The test expectation `stringContaining('src/mcp/server.ts')` becomes `'src/entrypoints/mcp-server.ts'`. That is a path string into `src/`, which the constraints allow.

- [ ] Steps:
  - Make the changes.
  - If `tests/mcp/server.test.ts` exercises argument parsing, import `parseArgs` from `#entrypoints/mcp-server.js`.
  - Run the CI set, including both stdio tests. Expected: green.
  - Commit `refactor: move the MCP server's process entry point to entrypoints (SW-52)`.

- [ ] **Step 6: Merge and clean up**

After all three merges, run the CI set on the project branch and confirm the boundary warning report is empty. Then remove the worktrees and their branches.

---

### Task 4: Domain barrels, error-level rules, architecture tests

**Files:**
- Create: `src/domains/<d>/index.ts` for each of the seven domains
- Create:
  - `tests/architecture/import-graph.ts`
  - `tests/architecture/import-graph.test.ts`
  - `tests/architecture/boundaries.test.ts`
- Modify: `eslint.config.mjs`, and every importer of a domain from outside it

**Interfaces:**
- `tests/architecture/import-graph.ts` exports:
  - `buildUnitGraph(srcRoot: string): Map<string, Set<string>>`. Units are `domains/<d>` or the top-level folder. It resolves relative specifiers and `#` aliases through the `package.json` `imports` map.
  - `findCycles(graph: Map<string, Set<string>>): string[][]`
- Barrel contents: the names that `src/` files outside the domain import, as named re-exports grouped by source file. Type-only names go in `export type { … }`. Tests may keep deep imports.

- [ ] **Step 1: Write the failing graph tests** in `tests/architecture/import-graph.test.ts`:
  - `it('finds a cycle in a graph that has one')`: `findCycles(new Map([['a', new Set(['b'])], ['b', new Set(['a'])]]))` has length 1, and its only cycle contains `'a'` and `'b'`.
  - `it('finds no cycle in an acyclic graph')`: `a → b → c` gives `[]`.
  - `it('src has no import cycles between top-level folders and domains')`: `findCycles(buildUnitGraph('src'))` equals `[]`.
- [ ] **Step 2: Run them**

Run: `./node_modules/.bin/vitest run tests/architecture/import-graph.test.ts`
Expected: FAIL, because `import-graph.ts` does not exist.

- [ ] **Step 3: Implement `buildUnitGraph` and `findCycles`.** Use DFS with an on-stack set, and report each cycle once.
- [ ] **Step 4: Run them.** Expected: PASS. If the `src` case fails, a Task 3 fix is incomplete; go back to the owning agent's area.
- [ ] **Step 5: Generate the barrels**

Use a script in the scratchpad. It merges duplicate imports from the same barrel into one declaration, and fails on any `import * as` from a domain. Rewrite outside importers in `src/` to `#domains/<d>/index.js`.

- [ ] **Step 6: Write the failing boundary tests**

In `tests/architecture/boundaries.test.ts`, build an ESLint `Linter` with the typescript-eslint parser and `buildBoundaryConfigs({ severity: 'error', requireDomainIndex: true })`. Verify import lines against virtual filenames. Use `it.each` tables:
- **Forbidden, one error each:**
  - `src/domains/rules/x.ts` importing `#app/bootstrap.js`
  - `src/domains/rules/x.ts` importing `#domains/actors/index.js` (not on the allowlist)
  - `src/domains/cadence/x.ts` importing `#domains/actors/characters/types.js` (deep import)
  - `src/tui/x.ts` importing `#domains/audit/index.js`
  - `src/tools/x.ts` importing `#composition/index.js`
  - `src/system-modules/x.ts` importing `#module-authoring/examples.js`
  - `src/shared/x.ts` importing `#infra/db/database.js`
  - `src/domains/narrative/x.ts` importing `../cadence/types.js`
  - `src/app/x.ts` importing `../tools/registry.js`
  - `tests/x.test.ts` importing `../src/tools/registry.js`
- **Allowed, zero errors:**
  - `src/domains/cadence/x.ts` importing `#domains/actors/index.js`
  - `src/domains/cadence/x.ts` importing `./types.js`
  - `src/app/x.ts` importing `#domains/campaign/index.js`
  - `src/entrypoints/x.ts` importing `#app/bootstrap.js`
  - `src/tools/x.ts` importing `./support/scope.js`
  - `tests/x.test.ts` importing `#domains/actors/characters/types.js`

Rows that depend on an allowlist entry deleted in Task 3 Step 3 use an entry that survived.

- [ ] **Step 7: Run them**

Run: `./node_modules/.bin/vitest run tests/architecture/boundaries.test.ts`
The test builds its own configs, so any failing row is a pattern bug in `boundaries.mjs`. Fix the patterns until every row passes. Before trusting a pass, check that each forbidden row reports exactly one error.
- [ ] **Step 8: Switch `eslint.config.mjs` to errors** with `buildBoundaryConfigs({ severity: 'error', requireDomainIndex: true })`. Run `npm run lint`. Expected: clean.
- [ ] **Step 9: Load smoke**

Run: `node --import tsx -e "await import('./src/entrypoints/cli.tsx'); await import('./src/entrypoints/mcp-server.ts'); await import('./src/entrypoints/module-check.ts')"`
Expected: exits 0 with no "before initialization" error. The entry points guard `main` on `process.argv[1]`, so nothing starts.

- [ ] **Step 10: Run the CI set and commit:** `build: domain barrels, import boundary rules as errors, architecture tests (SW-52)`

---

### Task 5: Docs, final verification, PR

**Files:**
- Modify:
  - `AGENTS.md` (Key Paths, the "If you change …" test path lists, a short dependency rules section pointing to `docs/architecture/invariants.md`)
  - `docs/architecture/overview.md`
  - `docs/architecture/invariants.md` (the rules table and the domain allowlist; adding an edge is a one-line change in `eslint/boundaries.mjs`)
  - `docs/testing.md`
  - `README.md`
  - `docs/current-state.md`
- Do not touch the dated files in `docs/superpowers/specs/` and `docs/superpowers/plans/`. They are historical records.

- [ ] **Step 1: Find stale paths in living docs**

Run: `grep -rnE "src/(core|db|engine|memory|modules|runtime|runtime-subjects|capabilities|character-state|characters|advancement-derived-state|owned-runtime-collections|entity-instantiation|policy|prompts|providers|session|terminal|content|config|filesystem|audit|cadence|narrative-state|resolution|rules|types)/" --include='*.md' . | grep -v "docs/superpowers/" | grep -v node_modules | grep -v .worktrees`
Expected after the edits: no output.

- [ ] **Step 2: Run the final checks**

Run the CI set. Then compare the test file and test counts with the Task 1 Step 1 baseline: plus 1 (stdio), plus the new architecture tests, nothing missing. Then run:

`git diff main --stat -- tests/mcp/__snapshots__/tools-list.json`

Expected: no diff.

- [ ] **Step 3: Commit:** `docs: describe the domain-oriented layout and import rules (SW-52)`
- [ ] **Step 4: Push and open the PR**

Push the branch and open a PR to `main`:
- Title: `refactor: domain-oriented src layout with # aliases and import boundary rules (SW-52)`
- Body: what moved, the dependency rules, the verification results, and `Resolves https://linear.app/indust-software/issue/SW-52/reorganize-src-into-a-domain-oriented-layout`.
- No attribution lines.
