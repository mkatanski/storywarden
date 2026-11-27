# Testing Guide

## Full Verification

Run these before claiming a change is complete. Each npm script runs an Nx target (`CLAUDE.md`, "Commands", lists them). CI runs Prettier, `nx sync:check` and the same targets, `lint`, `typecheck`, `test`, `build` and `check-modules`: on a pull request the tasks its change affects, on a push to `main` all of them.

- `npm run format:check`
- `npm run lint`
- `npm run check`
- `npm test`
- `npm run module:check` (every module in `systems/`)

`npm test` runs `nx run codex-dm:test`: Vitest over `tests/`, with the test files in parallel on two workers. Its target depends on `@storywarden/mcp-server:build`, because the stdio test, the golden session and the launch test start the built MCP server, `apps/mcp-server/dist/main.js`, as Codex does. Vitest compiles the code with Vite's Oxc transform, the same compiler and decorator options as the rolldown bundles. Nx forces colours in its tasks, so `vitest.config.ts` sets `FORCE_COLOR` to `0` for the tests that compare plain terminal text. Nx caches a passing run; `npm test -- --skip-nx-cache` runs it again. Vitest's flags that Nx has too (`-t`, `--exclude`) go after a second `--`: `npm test -- -- tests/tools -t 'binds each tool'`. Nx loads the root `.env` into the test task's environment, so a test passes its env to the use cases as an object and never reads `process.env`. `npm run test:watch` builds the MCP server bundle once; after changing code the server runs, rebuild it (`npx nx run @storywarden/mcp-server:build`) or restart the watch, or the stdio tests run the old server.

## Test Helpers

- `tests/support/expect.ts`: the Vitest `expect` with asymmetric matchers (`expect.any`, `expect.objectContaining`, ...) typed as `unknown` instead of `any`. Import `expect` from here when a matcher sits inside an expected object, otherwise typed linting reports an unsafe `any` assignment.
- `tests/support/defined.ts`: `defined(value, description)` narrows away `null` and `undefined` or throws. Use it instead of non-null assertions (`value!`).
- `tests/support/scripted-agent-runtime.ts`: `createScriptedAgentRuntime()`, an `AgentRuntime` with no model. Pass `scripted.runtime` as `agentRuntime` to `createLiveSession`, `openStorywarden` or `createLocalStudio`. Sessions replay queued runs (`queueRuns`: expected input fragments, tool calls, reply, or a function of the run that can `callTool`) or answer with `respond`; tool calls go to the live session's registry in process, so tool events carry the turn's metadata. `generate` replays `queueOutputs` or the `generate` option through the request's schema. It records sessions, inputs, tool calls and generate requests, and fails loudly on an unscripted run. This is how every use-case test drives the model.
- `tests/support/gm-input.ts`: `parseGmInput(input)` reads a GM turn or lifecycle input back into its parts (request, lifecycle kind, play mode, locale, engine policy, policy summary, session packet), so a scripted run can assert on what the GM received.
- `tests/support/gm-contexts.ts`: a fully filled GM turn context and lifecycle context for tests of the GM input and session.
- `tests/support/app-paths.ts`: `testAppPaths`, the `AppPaths` an app would pass: the repository's `systems/` folder (`REPO_SYSTEMS_ROOT` from `tests/support/systems-root.ts`) and the MCP server bundle (`BUILT_MCP_SERVER_ENTRY`). Spread it into the options of `createLiveSession` and `openStorywarden`; a test that copies a module into a temporary systems root overrides `systemsRoot` after it.
- `tests/support/mcp-stdio.ts`: seeds a temporary dnd5e campaign, launches the real MCP server from the launch config the Codex adapter hands to Codex, and connects the real MCP SDK client over stdio. Call `releaseStdioResources` in `afterEach`.
- `tests/support/capability-enabled-system.ts`: `createCapabilityEnabledSystem(systemsRoot)` copies `example-fantasy@0.2.0` into a temporary systems root as a module with the advancement-derived actor state capability; `createSpellGrantLookup` is the lookup it needs. Pass the same root as `systemsRoot` to `createLiveSession` or `createPersistentToolRegistry`. A test never writes into the repository's `systems/` folder: other test files read it at the same time.
- `tests/support/scripted-codex.ts`: a stand-in for the Codex SDK client (`CreateCodexClient`) that replays queued GM runs (expected prompt text, MCP tool calls, reply) against the real MCP server instead of calling a model. Only `tests/e2e/golden-session.test.ts` and `tests/apps/mcp-server/server-stdio.test.ts` use it, because they test the Codex adapter, the MCP process, the turn context file and SQLite together.
- `tests/support/wait-for-frame.ts`: `waitForFrame(lastFrame, check)` polls the last frame of an `ink-testing-library` render until `check`, an `expect` assertion, passes, then yields one `setImmediate` so React runs the effects that attach Ink's key listeners. TUI tests wait with it after every render and every key whose result shows on screen, never with a fixed `setImmediate` or `setTimeout`: under parallel test load a fixed wait can end before the frame is drawn or before the listener is attached, and the next key is lost. Ink hands a key to its listeners while `stdin.write` runs, so a callback the key should call, or must not call, can be checked right after the write. Add `afterEach(cleanup)` so no app from an earlier test keeps scheduling renders.

## Test Layout

`tests/` mirrors `src/`: a test sits in the folder that matches the source it mainly exercises, for example `tests/domains/actors/state/` for `src/domains/actors/state/`. Tests import source code through the `#` aliases from `package.json` (`#domains/actors/index.js`), never with `../../src/` paths; ESLint enforces this. Content tests for a bundled system module live under `tests/systems/<module>/`. `tests/architecture/` checks the import boundary patterns and the import graph of `src/`.

## Fast Targeted Verification

### Bootstrap / Session Flow

- `npm test -- tests/use-cases/live-session tests/use-cases/scopes tests/infra/ai`

### TUI

- `npm test -- tests/apps/tui tests/use-cases/storywarden.test.ts`

### Layout / Import Rules

- `npm test -- tests/architecture` (also pins the local ESLint rule `no-type-import-injection`)
- `npm run lint`

### System Modules

- `npm test -- tests/domains/game-system/discovery.test.ts tests/domains/game-system/module-loader`
- `npm run module:check -- reference-adventure@0.1.0`

### Policy / Prompts

- `npm test -- tests/domains/campaign/policy/policy-loader.test.ts tests/use-cases/live-session/gm tests/infra/ai/adapters/codex`

### Rules Lookup

- `npm test -- tests/domains/rules/rules-service.test.ts`

### Event Log / Audit

- `npm test -- tests/domains/audit/event-log.test.ts tests/domains/audit/turn-audit.test.ts tests/use-cases/live-session`

### Narrative State

- `npm test -- tests/domains/narrative/*.test.ts tests/tools/narrative.test.ts tests/use-cases/live-session`

### MCP Tools / Codex SDK

- `npm test -- tests/tools tests/apps/mcp-server tests/use-cases/tool-server tests/infra/ai`
- `tests/apps/mcp-server/server-stdio.test.ts` runs the MCP server as a child process through the real MCP SDK, against a temporary database; see `docs/codex-runtime-notes.md`
- `tests/e2e/golden-session.test.ts` plays a session end to end through the real live session and MCP server; only the model is scripted
- `tests/apps/mcp-server/server.test.ts` mocks the MCP SDK and the registry, and checks that `startMcpServer` registers exactly the registry's tools and wraps replies
- `tests/tools/tool-table.test.ts` pins the registration order of a session's registry (`ToolsModule` in `src/tools/tools-module.ts`), with and without a turn context, and checks every tool against its fixture in `tests/tools/fixtures/` (re-exported from `tests/tools/tool-fixtures.ts`): input and output parse, input parsing is idempotent, and both schemas convert to JSON Schema
- `tests/tools/<area>.test.ts` drive each tool class through `createToolRegistry`. A test builds its class with only the deps that class takes: fakes, with `notStubbed` and `createFakeEventLog` from `tests/tools/support/fakes.ts` (`tests/tools/scene.test.ts`), or the real services of a seed over an in-memory database, `seedRuntimeState()` or `seedNarrativeState()` in `tests/tools/support/` (`tests/tools/effects.test.ts` uses both)
- `tests/tools/registry.test.ts` and `tests/tools/tool-contract.test.ts` check the registry (order, availability, duplicate names) and the call contract every tool runs (input parsing, output validation, error texts)
- `tests/tools/tool-decorator.test.ts` checks what `@Tool` registers, and holds the type-level checks: each `@ts-expect-error` there fails `npm run check` if TypeScript stops rejecting a method whose types do not match its schemas

## When To Add Tests

Add or update tests when changing:

- bootstrap wiring
- module loading
- path containment
- prompt resolution
- policy loading
- rules lookup semantics
- event-log shape
- audit behavior
- narrative-state resolution and packet projection
- module authoring validation and example execution

## High-Value Regression Areas

- cross-system rules leakage
- path traversal through ids or locale
- missing pinned policy files
- prompt fallback order
- `/audit` durability after many public events
- narrative influence explanation linkage
- authoring-only `examples/` staying out of runtime boot
- MCP tool schemas that cannot be converted to JSON Schema, which break `tools/list` for every tool
