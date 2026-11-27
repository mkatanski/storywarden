# Storywarden

Instructions for coding agents working in this repo. `AGENTS.md` is a symlink to this file, so
Claude Code and Codex read the same text.

## Project

Storywarden is a local, terminal-first AI game master platform built with:

- TypeScript
- SQLite
- Codex SDK
- a local MCP server for deterministic tools

The npm package, the MCP server name and the default data folder (`.codex-dm-data`) still use
the project's earlier name, `codex-dm`.

The core product goal is one strong GM voice on top of deterministic mechanics, persistent state, and auditable tool use.

## Current Status

Platform `v1` and the platform-readiness epics are implemented on `main`.

What is done:

- Codex SDK live GM runtime
- deterministic MCP tool bridge
- SQLite persistence
- versioned system modules in `systems/<system-id>/<version>/`
- system-owned starter templates in `systems/<system-id>/<version>/templates/characters/`
- campaign pinning to one exact system module version
- file-backed campaign policy and prompt override loading
- owner audit plumbing and `/audit`
- prompt-assisted character creation plus YAML export/reload
- structured resolution for checks, saves, attacks, and contests
- passive / auto / hidden-roll resolution paths
- resource, effect, recovery, combat, and cadence runtime state
- narrative refs, relationships, consequences, threads, and narrative influence audit
- author-facing module validation and example execution harness
- a focused, SRD-backed D&D slice, `systems/dnd5e-basic/1.0.0/`: Fighter and Cleric at levels 1-3, a bounded set of species and backgrounds, starter equipment, selected spells and starter monsters

What is not done yet:

- D&D content beyond that slice: more classes, species, spells, monsters, items and progression
- manual live-play proof of the `dnd5e-basic` slice through the GM runtime
- vector retrieval
- plugin/hybrid system-module execution: loading code that a system module ships, at runtime. `src/plugins/` holds only built-in provider code that is compiled into the app and registered in `src/use-cases/scopes/`

Do not describe the repo as having a finished D&D game. It has a finished platform and a first, narrow D&D slice. `docs/current-state.md` has the details.

## Planned Move to NestJS and Nx

The repo is moving to an Nx monorepo of NestJS apps (`apps/`) and bounded-context libraries (`libs/`). Until that work lands, the layout and rules below describe the code as it is.

The toolchain is in place (SW-74): the repo is an Nx workspace, `apps/` holds one app shell per app that bundles that app's code from `src/apps/` with rolldown, and the code and tests stay in `src/` and `tests/` as one Nx project (see "Key Paths" and "Commands").

- `docs/architecture/nest-nx-target.md` is the agreed design: the Nx layout, tags and the layer rule, the context map, file and class names, Nest modules and ports, how the campaign and session scopes map onto singletons, the MCP tool order, CQRS, transactions and the test layout. Where a later issue's text and this document disagree, the document wins.
- `docs/architecture/nest-nx-file-map.csv` gives every file under `src/` and `tests/` its new path. `node tools/nest-nx-file-map.mjs` regenerates it and `--check` proves it covers every file; rerun both when you add, move or delete a file before the move lands.
- `docs/architecture/nest-nx-spike.md` records the toolchain spike: the build, the tests, the MCP launch, decorators, Drizzle, ESLint and CI, with measurements and the configuration to use. Section 14 of the design takes its decisions.
- The repo skills below describe the target framework and toolchain.

## Repo Skills

Skills live in `.claude/skills/<name>/`. Each has a lean `SKILL.md` and its depth in `references/`.

- `nestjs`: modules, providers and dependency injection, abstract-class ports, standalone application contexts, lifecycle and shutdown, `@nestjs/cqrs` (commands, queries, events, sagas, aggregates), DDD layers inside a feature, `nest-commander`, MCP servers on Nest, testing with `Test.createTestingModule`, and file naming.
- `nx`: workspace layout, project configuration, inferred tasks, tags and `@nx/enforce-module-boundaries`, generators, `@nx/vitest`, TypeScript project references, caching, `nx affected` and CI.

Use the matching skill before you write NestJS or Nx code or configuration. Add a new skill only for a workflow that repeats, and keep `SKILL.md` short.

## Core Invariants

- One campaign pins exactly one `systemModuleId` and one exact `systemModuleVersion`.
- Prompts live outside code and resolve in this order:
  - campaign override
  - system locale
  - system default locale
- Campaign policy is file-backed and versioned.
- Durable mechanics and state changes go through deterministic tools.
- Rules lookups must stay scoped to the active module pack.
- Missing pinned policy files for existing campaigns are an error.
- Filesystem-derived ids and locale segments must be validated before path use.
- Hidden mechanics must be persisted with visibility metadata and remain available to `/audit`.
- `scene.openThreads` stay ephemeral scene framing; durable narrative state lives in Epic 7 tables.
- Narrative state uses typed refs and semantic mutations, not arbitrary graph patches.
- Module `examples/` are authoring-only and must not affect runtime boot. The code structure guarantees this: example loading, validation and running live in `src/use-cases/authoring/`, and the module loader has no examples section or flag.

## Key Paths

`src/` is split by kind of code at the top level, with the game logic grouped by domain under `src/domains/`. The dependency rules are in `docs/architecture/invariants.md` and are enforced by ESLint (`eslint/boundaries.mjs`).

- `src/use-cases/`: typed operations that know no player text and no slash syntax. `index.ts` is the public API. `openStorywarden(env, options)` (`storywarden.ts`, internals in `storywarden/`) returns the `Storywarden` facade, which hands out `CampaignOnboarding` and `SessionHandle` handles. `characters/` holds `CampaignCharacters`, `api/` the contract types, and `live-session/` session setup, GM narration, and lifecycle. `live-session/gm/` is the GM agent: its contract and instructions, the turn and lifecycle inputs, the context packet, the prompt resolver, and the GM session on the AI runtime port. `studio/` holds the campaign draft agent. `tool-server/` serves the tools of one session to the MCP server process: its launch and arguments, the turn context file, and the persistent tool registry (`openSessionToolRegistry`). `authoring/` holds the `module:check` checker and the module examples (loading, validation, and the runner); the checker inspects a module first, then validates its examples. `scopes/` holds the three scope classes, which build the domain modules of each scope in dependency order: `AppScope` (`AppScope.open(dataFile)` opens and migrates the database, and `close()` closes it), `CampaignScope`, and `SessionScope`, which builds the `ToolsModule` last. The live session, the MCP server, onboarding, and module examples all build on them. `AppScope.createCampaignStudio` builds the campaign studio module, which needs no system module. `scopes/advancement-providers.ts` assembles the built-in advancement provider registry from `src/plugins/`. The scopes are only wiring: session startup and checkpoint saving are use cases in `live-session/`. `bootstrap.ts` exports `openLiveSession`, which opens a session handle on the caller's app scope (the facade's), and `createLiveSession`, which opens one on an app scope of its own that its `close()` closes (tests use it). One process opens one app scope: the facade's sessions and studio share it, and `dispose()` closes it
- `src/apps/`: one folder per app, each a thin client of `use-cases/` with its process entry point in `main.ts(x)`. Each entry resolves the paths its app runs with (`AppPaths`: the `systems/` folder, and for the TUI the built MCP server) from its own location, three folders below the workspace root both in `src/` and in its bundle, and passes them to the use cases, which never compute a path from their own file. `apps/tui/` is the ink terminal app (`npm run dev`): `commands/` (parser and command catalog), `controller/` (`createTuiController(storywarden)`: state machine, routing, dialog), `presenters/` (all player-facing text), plus components and hooks. `apps/mcp-server/` is the MCP stdio server process that Codex launches; `server.ts` registers every tool from the session's registry in a loop. `apps/module-check/` is `npm run module:check`. A future web app would be `apps/web/`
- `src/tools/`: every deterministic tool, defined once. Each area is a tool class (`DiceTools` in `dice.ts`, `EffectTools` in `effects.ts`, …) whose methods carry `@Tool` (name, description, zod input and output schemas) and which receives only the services its tools use through its constructor. Helpers that several areas share sit next to the classes, named for what they do (`schemas.ts`, `runtime-subjects.ts`, `runtime-state-events.ts`, `character-projection.ts`). `ToolsModule` (`tools-module.ts`) builds the tool classes of a session and the one registry over every tool, in registration order (`registry.ts`); see "Tools" in `docs/architecture/classes-and-modules.md`
- `src/plugins/`: system-specific code, one folder per plugin with an `index.ts` public API. `dnd5e-srd-v1/` is the advancement-derived-state provider of the D&D 5e SRD modules. Plugins are registered where the app is wired (`src/use-cases/scopes/advancement-providers.ts`), and the use-case entry points pass that registry down; the domains receive it and never import a plugin
- `src/domains/campaign/`: campaigns, canon, checkpoints, campaign files, `policy/` (campaign policy schema, loader, versions), `sessions/` (sessions, scene, recap), `drafts/` (campaign drafts)
- `src/domains/actors/`: runtime subjects: `characters/` (schema, creation, import/export, reconciliation), `state/` (resources, effects, recovery, runtime projection), `advancement/` (derived state, and the provider registry mechanics; the provider contract itself is in `ports.ts`), `owned-collections/` (items, prepared powers), `encounter-entities/`
- `src/domains/resolution/`: generic mechanical resolution contracts and evaluators, and dice
- `src/domains/cadence/`: combat, initiative, travel, rest, and progression state
- `src/domains/narrative/`: refs, narrative state, packet projection, and influence hooks
- `src/domains/rules/`: rules packs, compendium, and rules search
- `src/domains/audit/`: event log, turns, turn explanations, and owner audit
- `src/domains/game-system/`: system module discovery, loading, containment, validation, and the capability contract. Loading and validation take the advancement provider registry as an argument
- `src/infra/`: the SQLite connection, row parsing and migrations (`db/`), contained paths (`filesystem/`), env config (`config/`), and the AI runtime (`ai/`): the provider-neutral `AgentRuntime` port (`runtime.ts`), the `AiConfig` union (`config.ts`), `create-agent-runtime.ts`, which picks the adapter, and the Codex SDK adapter in `adapters/codex/`. `docs/architecture/ai-adapters.md` explains how to add a provider
- `src/shared/`: small helpers used everywhere (errors, JSON schema and JSON pointer helpers, visibility)
- `systems/`: versioned game systems
- `tests/`: regression and integration coverage; mirrors `src/`. `tests/support/app-paths.ts` gives tests the `AppPaths` an app would pass: the repository's `systems/` and the MCP server bundle
- `apps/<app>/`: the Nx app shells `@storywarden/tui`, `@storywarden/mcp-server` and `@storywarden/module-check`. Each has a `package.json` (`"type": "module"`, the packages its bundle imports at run time, its Nx settings) and a `rolldown.config.ts` that bundles `src/apps/<app>/main.ts(x)` into `dist/main.js`, with the SQL migrations copied to `dist/migrations/`. `tools/build/app-bundle.ts` holds the shared config. Codex launches `node apps/mcp-server/dist/main.js`; the TUI's build builds the MCP server first (`implicitDependencies`)
- `nx.json`, `tsconfig.base.json`: the Nx plugins (`@nx/rolldown/plugin`, `@nx/vitest`, `@nx/eslint/plugin`) and the compiler options (`"module": "preserve"`, legacy decorators with metadata). The root `package.json` is the Nx project `codex-dm`, which owns `src/` and `tests/`, with the targets `test` (which depends on `@storywarden/mcp-server:build`), `typecheck` and `lint`
- `eslint/`: `boundaries.mjs` (the import boundaries) and `no-type-import-injection.mjs` (the local rule that keeps an injected class out of `import type`)

## Layout and Import Rules

- Imports inside one top-level folder of `src/`, or inside one domain, are relative. Everything else uses the `#` aliases from `package.json` `imports`, for example `#domains/cadence/index.js`. Tests import source code only through aliases.
- Each domain's `index.ts` is its public API and only re-exports. Code outside a domain imports it through that file.
- Which folders may import which, and which domains may import which, is listed in `docs/architecture/invariants.md` and enforced by `eslint/boundaries.mjs`. A new domain-to-domain dependency is a one-line change to `DOMAIN_ALLOWLIST` there, and it must keep the domain graph acyclic.
- A new top-level folder of `src/` needs an entry in `LAYER_RULES` and a `#<folder>/*` alias in `package.json`; a new domain needs an entry in `DOMAIN_ALLOWLIST`. Without one the folder gets no boundary rules, and `tests/architecture/layout.test.ts` fails.
- Each folder under `src/apps/` is one app and must be listed in `APPS` in `eslint/boundaries.mjs`. Inside an app, imports are relative. An app imports `use-cases/` only through `#use-cases/index.js`, plus `#shared/*`; it never imports a domain or another app.
- Each folder under `src/plugins/` is one plugin and must be listed in `PLUGINS` in `eslint/boundaries.mjs`. Only `use-cases/` imports `plugins/` (today only `use-cases/scopes/advancement-providers.ts`), through each plugin's `index.ts`. Inside a plugin, imports are relative; a plugin imports only domain indexes (`#domains/<domain>/index.js`) and `#shared/*`, and never another plugin.
- `tests/architecture/` checks the boundary patterns and fails on any import cycle between top-level folders, domains and plugins.
- Repositories are `Sqlite*` classes behind named interfaces, services are plain classes, and a domain module builds them: one module per domain and scope (`ActorsModule`, `ActorsCampaignModule`, `CadenceSessionModule`, …). `docs/architecture/classes-and-modules.md` has the conventions and the list of modules. A rule that spans two domains is a named class owned by one domain, never code in a scope class in `src/use-cases/scopes/`.

## How To Work Safely

- Never push to `main`. Work on a branch and open a pull request; the repo allows squash merges only, and the pull request title becomes the commit subject on `main`. `.githooks/pre-push` blocks pushes to `main` once `git config core.hooksPath .githooks` is set.
- Preserve the separation between storytelling and mechanics.
- Keep system-specific behavior in system modules, not in core runtime code. System-specific code that a module cannot express as data lives in `src/plugins/` and is registered at wiring time in `src/use-cases/scopes/`.
- If you change bootstrap, the use-cases facade or a scope class, also inspect:
  - `tests/use-cases/scopes/*.test.ts`
  - `tests/use-cases/live-session/*.test.ts`
  - `tests/use-cases/storywarden.test.ts`
  - `tests/apps/tui/controller/*.test.ts`
  - `tests/use-cases/live-session/gm/*.test.ts`
  - `tests/e2e/golden-session.test.ts`
- If you change rules lookup behavior, inspect:
  - `tests/domains/rules/rules-service.test.ts`
  - `tests/use-cases/live-session/*.test.ts`
- If you change prompt or policy loading, inspect:
  - `tests/domains/campaign/policy/policy-loader.test.ts`
  - `tests/use-cases/live-session/gm/prompt-resolver.test.ts`
  - `tests/use-cases/live-session/gm/gm-input.test.ts`
  - `tests/infra/ai/adapters/codex/codex-runtime.test.ts`
- If you change event-log or audit behavior, inspect:
  - `tests/domains/audit/event-log.test.ts`
  - `tests/domains/audit/turn-audit.test.ts`
  - `tests/use-cases/live-session/*.test.ts`
- If you change narrative-state behavior, inspect:
  - `tests/domains/narrative/*.test.ts`
  - `tests/tools/narrative.test.ts`
  - `tests/use-cases/live-session/*.test.ts`
- If you change MCP tool schemas, a tool class, the `@Tool` decorator or the tool registry, or update `@openai/codex-sdk` / `@modelcontextprotocol/sdk`, inspect:
  - `tests/apps/mcp-server/server.test.ts`
  - `tests/apps/mcp-server/server-stdio.test.ts` (including the `tools/list` snapshot in `tests/apps/mcp-server/__snapshots__/tools-list.json`)
  - `tests/tools/tool-table.test.ts` (the registration order of all 57 tools, and the 56 without a turn context)
  - `tests/tools/<area>.test.ts` for each tool class you change
  - `tests/tools/registry.test.ts`, `tests/tools/tool-decorator.test.ts` and `tests/tools/tool-contract.test.ts` for the registry, the decorator and the call contract
  - `tests/infra/ai/adapters/codex/*.test.ts`
  - `docs/codex-runtime-notes.md`
- If you change the AI runtime port, the AI config or an adapter, inspect:
  - `tests/infra/ai/**/*.test.ts`
  - `tests/use-cases/live-session/gm/*.test.ts`
  - `tests/use-cases/studio/draft-agent.test.ts`
  - `tests/e2e/golden-session.test.ts` and `tests/apps/mcp-server/server-stdio.test.ts`
  - `docs/architecture/ai-adapters.md`
- If you change module authoring contracts, inspect:
  - `tests/use-cases/authoring/module-check*.test.ts` and `tests/apps/module-check/main.test.ts`
  - `tests/domains/game-system/module-loader*.test.ts`
  - `tests/use-cases/authoring/examples.test.ts`
  - `tests/systems/dnd5e-basic/authoring-examples.test.ts`
- If you change a plugin, the advancement provider contract or the provider registry, inspect:
  - `tests/plugins/**/*.test.ts`
  - `tests/domains/actors/advancement/*.test.ts`
  - `tests/use-cases/scopes/advancement-providers.test.ts`
  - `tests/domains/game-system/module-loader-capabilities.test.ts`
  - `tests/systems/dnd5e-basic/*.test.ts`
- If you change the layout or the import rules, inspect:
  - `eslint/boundaries.mjs`
  - `tests/architecture/*.test.ts`
  - `docs/architecture/invariants.md`
- If you change the toolchain (`nx.json`, an app shell in `apps/`, `tools/build/app-bundle.ts`, the tsconfigs or `vitest.config.ts`), check:
  - `npm run dev` on a real terminal: the TUI renders and takes keys
  - `tests/apps/mcp-server/server-stdio.test.ts`, `tests/e2e/golden-session.test.ts` and `tests/use-cases/tool-server/mcp-server-process.test.ts`, which start the MCP server bundle
  - `npm run module:check`, which runs the module-check bundle
  - `docs/architecture/nest-nx-target.md` (section 14) and the `nx` and `nestjs` skills

## Commands

The npm scripts run Nx targets, which Nx caches; add `--skip-nx-cache` to a target to run it again.

- `npm run dev`: `nx run @storywarden/tui:build --tui=false && node apps/tui/dist/main.js`. Nx builds the TUI and the MCP server bundles, then `node` runs the TUI as npm's direct child, so ink owns the terminal. `nx run @storywarden/tui:serve --tui=false` does the same through Nx; without `--tui=false`, Nx's terminal UI takes the keystrokes
- `npm test`: `nx run codex-dm:test`, Vitest over `tests/` (never `.worktrees/`), after building the MCP server bundle that the stdio, golden-session and launch tests start. Paths after `--` go to Vitest: `npm test -- tests/apps/tui`. Nx keeps the flags it has itself (`-t`, `-p`, `--exclude`, `--verbose`), so pass those after a second `--`, with everything Vitest should get: `npm test -- -- tests/tools -t 'binds each tool'`
- `npm run check`: `nx run codex-dm:typecheck`, `tsc` without emitting
- `npm run lint`: `nx run-many -t lint`, ESLint for every project; the root project's target skips `apps/`, whose projects lint their own files
- `npm run module:check`: `nx run @storywarden/module-check:check-modules`, which builds the checker and runs it over `systems/`; `npm run module:check -- reference-adventure@0.1.0` checks one module
- `npm run format` and `npm run format:check`: Prettier over every file
- `npm run test:watch`: builds the MCP server bundle once, then runs Vitest in watch mode. The tests that start the MCP server keep using that bundle, so after changing code the server runs, rebuild it (`npx nx run @storywarden/mcp-server:build`) or restart the watch

When an agent runs Nx, Nx prints only a summary and the path of each failed task's log; add `--output-style=stream` to see the output inline.

Nx loads the root `.env` into the environment of every task it runs, tests and `module:check` included. Code reads its configuration from the env object it is given, and only the TUI's entry passes `process.env`, so no test may read `process.env`: a developer's `.env` must not change a test.

## Verification

Run these before claiming completion. CI runs Prettier, `nx sync:check` and the same Nx targets (`lint`, `typecheck`, `test`, `build`, `check-modules`): on a pull request the tasks its change affects, on `main` all of them.

- `npm run format:check`
- `npm run lint`
- `npm run check`
- `npm test`
- `npm run module:check`

ESLint uses typescript-eslint `strictTypeChecked`. Do not disable rules with comments or per-file config; fix the type or the code instead.

ESLint also caps code in `src/` at 150 lines per function and 400 lines per file, not counting blank lines and comments. When code outgrows that, split it by responsibility. Keep the module's path and exports stable so importers don't change, and move the internals into a folder named after the module, as `src/domains/rules/rules-service.ts` does with `src/domains/rules/rules-service/`.

## Important Docs

- `README.md`
- `docs/current-state.md`
- `docs/architecture/overview.md`
- `docs/architecture/invariants.md`
- `docs/architecture/classes-and-modules.md`
- `docs/architecture/ai-adapters.md`
- `docs/testing.md`
- `docs/billing-and-auth.md`
- `docs/distribution-notes.md`
- `docs/codex-runtime-notes.md`
- `docs/platform-readiness-epics.md`
- `docs/reference/dm-toolkit-reference.md`
- `docs/roadmap.md`
- `docs/superpowers/specs/2026-04-18-codex-dm-design.md`
- `docs/superpowers/specs/2026-04-18-codex-dm-system-modules-design.md`
- `docs/superpowers/specs/2026-04-19-codex-dm-resolution-engine-design.md`
- `docs/superpowers/specs/2026-04-19-codex-dm-resource-effect-recovery-engine-design.md`
- `docs/superpowers/specs/2026-04-19-codex-dm-combat-time-design.md`
- `docs/superpowers/specs/2026-04-19-codex-dm-module-authoring-support-design.md`
- `docs/superpowers/specs/2026-04-19-epic-7-narrative-state-design.md`
