# SW-52: Domain-Oriented Layout for `src/`

- Issue: [SW-52](https://linear.app/indust-software/issue/SW-52/reorganize-src-into-a-domain-oriented-layout)
- Date: 2026-11-27
- Status: approach A chosen by the user (layers on top, domains under `domains/`, `#` import aliases, ESLint boundary rules); reviewed by a builder check; waiting for the user's approval
- Related: [SW-53](https://linear.app/indust-software/issue/SW-53/make-app-independent-of-the-terminal-and-move-presentation-into-tui) (headless `app/` API, presenters in `tui/`) and [SW-54](https://linear.app/indust-software/issue/SW-54/provider-neutral-gm-port-with-a-codex-adapter) (provider-neutral GM port with adapters). Both start after this one lands and build on this layout.

## Intent

The user finds the current `src/` layout hard to read. It mixes two ways of splitting code:

- Some concerns have their own folder with services and types (`cadence/`, `narrative-state/`, `character-state/`).
- Their repositories live together in `db/repositories/`, and their MCP tools live in `tools/`.

One feature is therefore spread over three or four folders. Narrative state, for example, lives in `narrative-state/`, `db/repositories/narrative-*`, `tools/narrative/`, and `memory/context-packet.ts`.

On top of that:

- Several folders are grab-bags. `engine/` holds dice, checkpoints, and the MCP tool registry. `core/types.ts` mixes app config with `SceneState`.
- Nine folders hold a single file.
- The folder-level import graph has cycles: `cadence ↔ db`, `gm ↔ memory`, `gm ↔ policy`, `characters ↔ character-state`, `characters ↔ advancement-derived-state`, `engine ↔ runtime`, `engine ↔ tools`, and `modules ↔ runtime` (through `modules/examples/runtime.ts`). `mcp/` imports from `app/`.

After this project:

- Every file sits in a folder whose name says what kind of code it is.
- Code for one domain sits together, its repositories included.
- Dependencies point in one direction, and ESLint enforces it.

This project is structure only. Behaviour does not change.

## Goals

- The target layout below, with every file of `src/` moved to its place and every test moved to the mirrored place under `tests/`.
- Imports that cross a top-level folder, or cross from one domain into another, use `#` aliases defined in `package.json` `imports`. Imports inside one top-level folder (or inside one domain) stay relative.
- Each domain has an `index.ts` that only re-exports its public API. Code outside a domain imports it only through that file.
- ESLint `no-restricted-imports` enforces the dependency rules below, including the allowlist of domain-to-domain imports. CI fails on a violation.
- No folder-level import cycles remain, and a committed architecture test keeps it that way: it builds the import graph of `src/` at the level of top-level folders and domains and fails on any cycle. It needs no new dependency.
- Docs that list paths are updated: `AGENTS.md`, `docs/architecture/overview.md`, `docs/architecture/invariants.md` (dependency rules), `docs/testing.md`, `README.md`.
- `npm run format:check`, `npm run lint`, `npm run check`, `npm test`, and `npm run module:check` pass. The MCP `tools/list` snapshot is byte-identical.

## Non-goals

- Changing what `app/` returns, or moving slash-command parsing, the command catalog, help texts, or the campaign wizard into `tui/`. That is project 2. `terminal/commands.ts` and `app/command-catalog.ts` stay in `app/` for now.
- Introducing a GM port, provider-neutral config, or a Claude adapter. That is project 3. The Codex files only move to `gm/adapters/codex/` here.
- Moving domain logic out of `tools/support/` (for example `narrative-influence.ts`) or out of `app/`.
- Renaming exported symbols.
- Changing tool contracts, the database schema, migrations, prompts, or policy files.

## Anti-goals

- Any change a test can observe. Test edits are limited to import specifiers, moved file locations, path strings that point into `src/`, and setup wiring that a boundary fix forces (for example passing in a dependency that the code used to import itself). Assertions and expected values never change.
- `index.ts` files with logic in them. The user's rule: `index.ts` only re-exports.
- Disabling a lint rule anywhere, or weakening an existing option.
- New runtime dependencies. A codemod tool may run from the scratchpad, but it is not added to `package.json`.
- Barrels that introduce a runtime import cycle. Barrels are generated only after the folder graph is acyclic (phase 5).

## Constraints

- Node 26, TypeScript with `module: NodeNext` and `moduleResolution: NodeNext`, tsx at runtime (the CLI, `module:check`, and the MCP server that Codex spawns with `node --import tsx`), Vitest 3.
- `#` aliases resolve against the nearest `package.json`, not the working directory. The MCP server process starts from the Codex workspace under `dataDir`, so this matters. It is the reason the user chose `#` over `@/` with tsconfig `paths`.
- ESLint `strictTypeChecked`, no disables, 400 lines per file and 150 per function in `src/`.
- Never push to `main`. One branch and one squash-merged PR for this project. Agents work in `.worktrees/` with `node_modules` symlinked, and their branches merge into the project branch.
- No attribution trailers in commits or PR text.
- Use context7 to check current Node, TypeScript, Vitest, and ESLint docs before relying on a feature.

## Approaches

**A. Layers on top, domains under `domains/` (chosen).** The top level names kinds of code: entry points, TUI, app, GM, tools, composition, module loading, domains, infra, shared. `domains/` groups seven domains. Each domain owns its types, services, definition loaders, and repositories.

- Pros: a path shows where a file sits in the dependency order, so ESLint can check the order with path patterns. Moving repositories into their domains removes `cadence ↔ db`. Merging five folders into `domains/actors/` removes the `characters ↔ character-state ↔ advancement-derived-state` cycles.
- Cons: deeper paths, which the `#` aliases offset. Barrels need discipline.

**B. The same domains flat in `src/`, next to the layers.** Shorter paths, but the top level again holds about sixteen folders of different kinds, which is what the user finds unreadable today. Lint patterns would also have to list every domain by name.

**C. Full hexagonal layout inside every domain** (`domain/`, `application/`, `infrastructure/`). Clean on paper, but at 29k lines most domains would have 3–10 files per layer. The folder count roughly triples, and nothing gets easier to find.

**Rejected: MCP tools inside their domains.** Every tool takes the shared `ToolContext`, which references every domain's services. Tools inside domains would create domain-to-domain cycles at once.

### Two changes to the sketch the user saw, and why

- **`tools/` is a top-level folder, not `mcp/tools/`.** `composition/` builds the `ToolContext` and the registry, and `mcp/server.ts` uses `composition/`. With tools under `mcp/`, the folders `mcp ↔ composition` would form a cycle. `mcp/` is now only the stdio transport for the tool registry. Project 3 can then call the same registry in-process from a non-MCP adapter.
- **`module-authoring/` is a new top-level folder.** Loading a module runs its validation, which validates `examples/`. Running examples boots the whole runtime through `composition/`. If both stayed in `system-modules/`, then `system-modules → composition → system-modules` would form a cycle. Static example validation stays in `system-modules/`. The example runner and the `module:check` checker move to `module-authoring/`.

## Target layout

```
src/
  entrypoints/       process entry points: cli.tsx, module-check.ts, mcp-server.ts
  tui/               ink UI: app, components, hooks, markdown, mouse
  app/               live session, campaign shell, studio, campaign services
  gm/                GM runtime: instructions, types, prompts/, context/, adapters/codex/
  mcp/               MCP stdio server that serves the tool registry
  tools/             deterministic tools: definitions, registry, ToolContext, support
  composition/       builds storage, repositories, services and the ToolContext (today's runtime/)
  module-authoring/  module:check checker and the example runner
  system-modules/    module discovery, loading, validation, capabilities, built-in providers
  domains/
    campaign/        campaigns, canon, checkpoints, campaign files, policy/, sessions/, drafts/
    actors/          runtime subjects: characters/, state/, advancement/, owned-collections/, encounter-entities/
    resolution/      checks, saves, attacks, contests, dice
    cadence/         combat, initiative, travel, rest, progression
    narrative/       refs, relationships, consequences, threads, influence
    rules/           rules packs, compendium, search, pack-scoped refs
    audit/           event log, turns, explanations, owner audit
  infra/             db/ (connection, row-query, migrations), filesystem/, config/
  shared/            error messages, promiseTry, JSON schema helpers, JSON pointer, visibility
```

Naming:

- **`actors`** is the domain of runtime subjects: characters and encounter entities. Both have resources, effects, and recovery, which is why those live in one domain.
- **`composition`** replaces `runtime`. That word now means four things in this codebase (GM runtime, runtime subjects, runtime state, and the runtime container).
- **`infra`**, not `platform`. The repo calls the whole product "the platform".

### Conventions inside a folder

- The AGENTS.md rule stays: a module `x.ts` whose internals outgrow it keeps its path, and the internals go to a folder `x/` next to it. Repository internals follow it too. `db/repositories/campaign/` becomes `campaign-repository/` next to `campaign-repository.ts`.
- Repositories sit with their domain and keep the `-repository.ts` suffix.
- File names stay as they are unless the map below renames them.

## Dependency rules

| Folder | May import from |
|---|---|
| `entrypoints/` | anything in `src/` |
| `tui/` | `app/`, `shared/` |
| `app/` | `gm/`, `tools/`, `composition/`, `system-modules/`, `domains/`, `infra/`, `shared/` |
| `mcp/` | `composition/`, `tools/`, `system-modules/`, `infra/`, `shared/` |
| `module-authoring/` | `composition/`, `tools/`, `system-modules/`, `domains/`, `infra/`, `shared/` |
| `composition/` | `tools/`, `system-modules/`, `domains/`, `infra/`, `shared/` |
| `gm/` | `tools/`, `domains/`, `infra/`, `shared/` |
| `tools/` | `domains/`, `infra/`, `shared/` |
| `system-modules/` | `domains/`, `infra/`, `shared/` |
| `domains/<d>/` | other domains through `#domains/<other>/index.js` only, plus `infra/` and `shared/` |
| `infra/` | `shared/` |
| `shared/` | nothing in `src/` |

- Type-only imports follow the same rules.
- Domain-to-domain imports are an explicit allowlist in `eslint.config.mjs` (decided by the user). Each domain lists the domains it may import. Any other domain is forbidden. The starting allowlist:

  | Domain | May import domains |
  |---|---|
  | `actors` | `rules`, `audit` |
  | `cadence` | `actors`, `audit` |
  | `resolution` | `actors` |
  | `narrative` | `audit` |
  | `campaign` | `actors`, `audit` |
  | `rules` | none |
  | `audit` | none |

  The builder confirms these edges against the code after phase 3 and trims any that turn out unused. A new edge later is a one-line change in the ESLint config, so it shows up in review. The allowlist itself must stay acyclic. The architecture test (see Goals) catches a cycle if someone adds one anyway.
- Tests may import anything, but only through `#` aliases. No `../../src/` paths.

## Aliases

`package.json` gets an `imports` map with one entry per top-level folder of `src/`, for example `"#domains/*": "./src/domains/*"`, `"#shared/*": "./src/shared/*"`, and so on. Specifiers keep the `.js` extension, as the code does today: `#domains/cadence/index.js`, `#infra/db/database.js`. Phase 1 checks that tsc, tsx, Vitest, and the spawned MCP server all resolve them before anything moves.

## File map

Folder rules apply to everything under the folder unless a more specific row says otherwise. "Same names" means the relative path under the folder is kept.

| From | To |
|---|---|
| `src/cli.tsx` | `src/entrypoints/cli.tsx` |
| `src/module-check-cli.ts` | `src/entrypoints/module-check.ts` |
| `src/tui/**` | unchanged |
| `src/types/marked-terminal.d.ts` | `src/tui/markdown/marked-terminal.d.ts` |
| `src/app/bootstrap.ts`, `shell.ts`, `studio.ts`, `campaign-services.ts`, `command-catalog.ts`, `live-session/**` | unchanged |
| `src/app/cli-shell/**` | `src/app/shell/**` |
| `src/terminal/commands.ts` | `src/app/parse-command.ts` |
| `src/app/campaign-files.ts` | `src/domains/campaign/campaign-files.ts` |
| `src/app/system-runtime-support.ts` | `src/composition/system-runtime-support.ts` |
| `src/gm/instructions.ts`, `src/gm/types.ts` | unchanged |
| `src/gm/codex-gm.ts` | `src/gm/adapters/codex/codex-gm.ts` |
| `src/providers/codex-sdk.ts` | `src/gm/adapters/codex/codex-sdk.ts` |
| `src/prompts/prompt-resolver.ts` | `src/gm/prompts/prompt-resolver.ts` |
| `src/memory/context-packet.ts` | `src/gm/context/context-packet.ts` |
| `src/mcp/server.ts` | unchanged in phase 2; split in phase 4 |
| `src/tools/**` | unchanged |
| `src/runtime/**` | `src/composition/**` (same names) |
| `src/engine/persistent-tool-registry.ts` | `src/composition/persistent-tool-registry.ts` |
| `src/modules/{discovery,module-loader,module-root,types,diagnostics,validation}.ts`, `src/modules/validation/**` | `src/system-modules/` (same names) |
| `src/modules/examples.ts`, `src/modules/examples/{loading,schemas,types,validation,references,cadence-references,reference-context,example-diagnostics}.ts` | `src/system-modules/` (same names) |
| `src/modules/examples/{runner,run-handlers,runtime}.ts` | `src/module-authoring/examples/` (same names) |
| `src/modules/checker.ts` | `src/module-authoring/checker.ts` |
| `src/capabilities/types.ts` | `src/system-modules/capabilities.ts` (split in phase 3) |
| `src/advancement-derived-state/{provider-registry,config-loader}.ts` | `src/system-modules/advancement-providers/` (same names) |
| `src/advancement-derived-state/providers/**` | `src/system-modules/advancement-providers/**` (drop the `providers/` level) |
| `src/advancement-derived-state/{service,runtime-repair,types}.ts` | `src/domains/actors/advancement/` |
| `src/db/repositories/character-derived-state-repository.ts` | `src/domains/actors/advancement/` |
| `src/characters/json-pointer.ts` | `src/shared/json-pointer.ts` |
| `src/characters/**` (the rest) | `src/domains/actors/characters/**` |
| `src/db/repositories/character-repository.ts`, `character/**` | `src/domains/actors/characters/character-repository.ts`, `character-repository/**` |
| `src/character-state/**` | `src/domains/actors/state/**` |
| `src/db/repositories/runtime-subject-{resource,effect}-repository.ts` | `src/domains/actors/state/` |
| `src/owned-runtime-collections/**` | `src/domains/actors/owned-collections/**` |
| `src/db/repositories/{owned-item,prepared-power}-repository.ts` | `src/domains/actors/owned-collections/` |
| `src/entity-instantiation/**` | `src/domains/actors/encounter-entities/**` |
| `src/db/repositories/encounter-entity-repository.ts` | `src/domains/actors/encounter-entities/` |
| `src/runtime-subjects/types.ts` | `src/domains/actors/runtime-subject.ts` |
| `src/resolution/**` | `src/domains/resolution/**` |
| `src/engine/{dice,random}.ts` | `src/domains/resolution/` |
| `src/cadence/**` | `src/domains/cadence/**` |
| `src/db/repositories/cadence-state-repository.ts`, `cadence-state/**` | `src/domains/cadence/cadence-state-repository.ts`, `cadence-state-repository/**` |
| `src/db/repositories/progression-repository.ts` | `src/domains/cadence/` |
| `src/narrative-state/**` | `src/domains/narrative/**` |
| `src/db/repositories/{narrative-ref,narrative-thread,narrative-consequence,pending-narrative-influence}-repository.ts` | `src/domains/narrative/` |
| `src/db/repositories/relationship-state-repository.ts`, `relationship-state/**` | `src/domains/narrative/relationship-state-repository.ts`, `relationship-state-repository/**` |
| `src/rules/**` | `src/domains/rules/**` |
| `src/audit/**` | `src/domains/audit/**` |
| `src/memory/event-log.ts` | `src/domains/audit/event-log.ts` |
| `src/db/repositories/explanation-repository.ts`, `explanation/**` | `src/domains/audit/explanation-repository.ts`, `explanation-repository/**` |
| `src/db/repositories/turn-repository.ts`, `turn/**` | `src/domains/audit/turn-repository.ts`, `turn-repository/**` |
| `src/db/repositories/campaign-repository.ts`, `campaign/**` | `src/domains/campaign/campaign-repository.ts`, `campaign-repository/**` |
| `src/db/repositories/canon-repository.ts` | `src/domains/campaign/canon-repository.ts` |
| `src/engine/checkpoints.ts` | `src/domains/campaign/checkpoints.ts` |
| `src/policy/**` | `src/domains/campaign/policy/**` |
| `src/db/repositories/policy-version-repository.ts`, `policy-version/**` | `src/domains/campaign/policy/policy-version-repository.ts`, `policy-version-repository/**` |
| `src/db/repositories/session-repository.ts` | `src/domains/campaign/sessions/session-repository.ts` |
| `src/session/support.ts` | `src/domains/campaign/sessions/support.ts` |
| `src/memory/recap-service.ts` | `src/domains/campaign/sessions/recap-service.ts` |
| `src/content/studio-service.ts` | `src/domains/campaign/drafts/studio-service.ts` |
| `src/content/studio-prompts.ts` | deleted (nothing imports it) |
| `src/db/database.ts`, `row-query.ts`, `migrations/**` | `src/infra/db/` (same names) |
| `src/filesystem/**` | `src/infra/filesystem/**` |
| `src/config/env.ts` | `src/infra/config/env.ts` |
| `src/core/{error-message,promise-try,json-schema}.ts` | `src/shared/` |
| `src/core/types.ts` | `src/shared/core-types.ts` temporarily; split and removed in phase 3 |

Phase 2 also has to fix path-relative URLs by hand, because a codemod that rewrites import specifiers does not see them:

- `src/module-check-cli.ts`: `new URL('../systems/', …)`
- `src/app/cli-shell/installed-systems.ts`: `new URL('../../../systems/', …)`
- `src/gm/codex-gm.ts`: `MCP_SERVER_PATH` (`../mcp/server.ts`) and `SYSTEMS_ROOT`
- `src/modules/module-root.ts`: `DEFAULT_SYSTEMS_ROOT`
- `src/db/database.ts`: `./migrations/` (unchanged if the folder moves with the file)
- in tests: the `vi.mock('../../src/engine/persistent-tool-registry.js', …)` path in `tests/mcp/server.test.ts`, the `'src/mcp/server.ts'` expectation in `tests/gm/codex-gm.test.ts`, the `new URL('../../systems/…')` and `new URL('../fixtures/…')` paths in tests that move to a different depth, and the launcher path in `tests/support/mcp-stdio.ts`
- the `dev` and `module:check` scripts in `package.json`

## Type splits (phase 3)

These files mix concerns that now belong to different folders. Each part moves to its owner and importers are updated:

| File | Part | Goes to |
|---|---|---|
| `shared/core-types.ts` | `playModeSchema`, `PlayMode` | `domains/campaign/types.ts` |
| | `SceneState` | `domains/campaign/sessions/types.ts` |
| | `CharacterSummary` | `domains/actors/characters/types.ts` |
| | `appProviderSchema`, `modelReasoningEffortSchema`, `appConfigSchema`, and their types | `infra/config/types.ts` |
| `system-modules/capabilities.ts` | capability family and declaration schemas | stay |
| | `packScopedRefSchema`, `PackScopedRef` | `domains/rules/` |
| | advancement state and derived output schemas | `domains/actors/advancement/types.ts` |
| | `entityBlueprintRefSchema`, `EntityBlueprintRef` | `domains/actors/encounter-entities/types.ts` |
| `domains/audit/types.ts` | `visibilitySchema`, `Visibility` | `shared/visibility.ts` |
| `gm/types.ts` | `GmPolicySummary`, `GmEnginePolicy` | `domains/campaign/policy/types.ts` (this removes `campaign → gm`) |

## Known boundary violations after the move (phase 4)

After phases 2 and 3, these imports still break the rules. Each is a small, local change:

1. **`domains/actors/advancement/service.ts` imports the provider registry from `system-modules/`.** Today `createAdvancementDerivedStateService({ system, repo, providers?, now? })` falls back to the built-in registry when `providers` is omitted. Fix: `providers` becomes required, and `composition/` passes the built-in provider map from `system-modules/advancement-providers/`. The registry and the `dnd5e-srd-v1` provider stay in `system-modules/`, per the AGENTS.md rule that system-specific behaviour lives with system modules, not in core code. Tests that rely on the fallback (`tests/characters/service.test.ts` around lines 730 and 826, plus any in the advancement service tests) pass the same map explicitly. That is a wiring change, allowed by the anti-goals.
2. **`domains/rules/rules-pack.ts` imports `LoadedSystemModule` from `system-modules/`.** Fix: `createRulesPackFromModule` takes a narrow input type declared in `rules/`, or moves to `composition/`.
3. **`system-modules/examples.ts` re-exports `runModuleExamples`, which now lives in `module-authoring/`.** Fix: `module-authoring/examples.ts` re-exports the runner, and the `system-modules/` file keeps only static validation.
4. **`mcp/server.ts` is both the server and a process entry point.** Fix: argument parsing and the `main` guard move to `entrypoints/mcp-server.ts`, and the Codex adapter's `MCP_SERVER_PATH` points at it.

Phase 4 starts by running the boundary rules in report mode. Anything else it finds is fixed the same way, without changing behaviour.

## Tests

`tests/` mirrors `src/`: `tests/<path of the source file's folder>/`. Examples: `tests/character-state/*` goes to `tests/domains/actors/state/`, and `tests/engine/persistent-tool-registry*` goes to `tests/composition/`. Repository tests in `tests/db/` go to the domain that owns the repository. `tests/db/row-query.test.ts` and `tests/db/game-db/` go to `tests/infra/db/`.

`tests/support/`, `tests/fixtures/`, `tests/e2e/`, and `tests/mcp/__snapshots__/` stay where they are. All test imports of source code switch to `#` aliases.

## Execution

The user wants large refactors split across agents running at once. The bulk of this project, though, is a mechanical move that touches nearly every import in the repo. Agents moving files in parallel would all rewrite the same importers (`composition/campaign-runtime.ts` and `tools/context.ts` import from over a dozen folders), so their branches would conflict everywhere. The move is therefore one scripted step, and agents take the parts that are independent.

1. **Toolchain check (serial).** Add the `imports` map. Switch one import in `src/` and one in `tests/` to an alias. Confirm tsc, Vitest, tsx (`npm run module:check`), and the MCP stdio test resolve them. Record the test count baseline.
2. **Scripted move (serial, one commit).** A script applies the file map with `git mv`, so history follows the files. It rewrites every import specifier in `src/` and `tests/` (alias across folders, relative inside), deletes `studio-prompts.ts`, and moves the tests. Path-relative URLs and the `package.json` scripts are fixed by hand. Verify: format, lint, check, test, module:check.
3. **Type splits (serial, one commit).** As listed above. These touch importers across many folders, so they run before any agent starts.
4. **Boundary fixes (parallel agents in `.worktrees/`).** The four violations above plus anything the report finds. Each agent owns a disjoint set of files and keeps exported names stable. Their branches merge into the project branch.
5. **Barrels, lint, docs (serial).** Generate each domain's `index.ts` from what code outside the domain imports, and rewrite those imports to `#domains/<d>/index.js`. Enable the boundary rules in `eslint.config.mjs` and add the architecture test. Update the docs. Run the full CI set, `module:check` included.

Parallelism in this project is limited to phase 4 and the doc updates. Projects 2 and 3 split into independent pieces much better.

## Verification

- `npm run format:check`, `npm run lint`, `npm run check`, `npm test`, `npm run module:check`, all green.
- Same number of tests as the phase 1 baseline, and no assertion changes beyond paths.
- `tests/mcp/__snapshots__/tools-list.json` unchanged.
- The boundary rules are on and pass.
- The architecture test (for example `tests/architecture/import-graph.test.ts`) passes, and it fails when a cycle is introduced on purpose.

## Left to the builder

- The codemod tool (for example ts-morph run from the scratchpad) and how it is scripted.
- The exact ESLint configuration: how the per-folder and per-domain `no-restricted-imports` blocks are generated from the rules table and the allowlist, and the patterns, including how relative imports that leave their top-level folder or domain are caught. In flat config, the last block that sets a rule for a file replaces earlier ones, so each file needs exactly one boundary block.
- Which test goes where when a test file exercises several folders: put it with what it mainly tests.
- Where `tests/modules/dnd5e-basic/` goes: `tests/module-authoring/`, or a new `tests/systems/` if its tests are about the module's content.
- Commit granularity inside each phase.
