# Architecture Overview

## Runtime Shape

The product uses one authoritative GM runtime for narration and pacing, with deterministic local tools for persistent mechanics and state.

High-level loop:

1. terminal input arrives at the TUI (`src/apps/tui/`); its controller parses slash commands (`commands/`) and calls typed operations on the `Storywarden` facade or a `SessionHandle` (`src/use-cases/`); free text becomes a GM turn
2. session setup (`src/use-cases/live-session/session-setup.ts`) loads campaign, pinned system module, policy, and prompt bundle
3. `src/use-cases/live-session/narration-context.ts` assembles a context packet
4. Codex GM runs with prompt fragments plus live context
5. Codex calls deterministic MCP tools when mechanics or durable state are involved
6. tool results persist to SQLite
7. the use case returns typed results; the TUI presenters turn them into player-facing text

## Major Subsystems

The folder layout and the import rules between folders and domains are in `docs/architecture/invariants.md` ("Code Layout And Import Boundaries").

### Use Cases

- `src/use-cases/index.ts` (public API) and `src/use-cases/storywarden.ts` (`openStorywarden`, the `Storywarden` facade)
- `src/use-cases/bootstrap.ts` and `src/use-cases/live-session/`
- `src/use-cases/scopes/` (`AppScope`, `CampaignScope` and `SessionScope`: they open the database and build the domain modules of each scope, and the session scope builds the `ToolsModule`)
- `src/use-cases/characters/` (`CampaignCharacters`)
- `src/use-cases/studio.ts`
- `src/use-cases/api/` (contract types)
- `src/use-cases/tool-server/` (the MCP server process launch, the turn context file, and the persistent tool registry of one session)
- `src/use-cases/authoring/` (`module:check`, and module examples: loading, validation and the runner)

Responsibilities:

- session boot
- context assembly
- campaign draft generation
- rules lookup, checkpoints, policy, audit and turn explanation
- character import, export, reload and prompt-assisted creation

Use cases are typed operations. They format no player text and know no slash syntax. Expected failures return `{ ok: false, error }` data.

### Apps

- `src/apps/tui/` (the ink terminal app: `commands/`, `controller/`, `presenters/`, components, hooks; `main.tsx` is the process entry point of `npm run dev`)
- `src/apps/mcp-server/` (the MCP stdio server process that Codex launches: `main.ts` and `server.ts`)
- `src/apps/module-check/` (`npm run module:check`: `main.ts`)

Each app is a thin client of `use-cases/`, and its process entry point is its `main.ts` (`main.tsx` for the TUI). rolldown bundles each entry into `apps/<app>/dist/main.js` (the Nx app shells in `apps/`), and the apps run from those bundles: Codex launches `node apps/mcp-server/dist/main.js`. Each entry passes the use cases the paths its app runs with (`AppPaths`), resolved from its own location. A web app is not built yet; it would live in `src/apps/web/`.

Responsibilities:

- slash-command parsing and routing
- the campaign creation dialog
- presenters that turn use-case results into player text

### AI Runtime And Agents

- `src/infra/ai/runtime.ts` (the `AgentRuntime` port: agent sessions with tools, and structured `generate`)
- `src/infra/ai/config.ts` and `src/infra/ai/create-agent-runtime.ts` (the `AiConfig` union and the adapter choice)
- `src/infra/ai/adapters/codex/` (the Codex SDK adapter, its config and env reader, and the Codex preamble)
- `src/use-cases/live-session/gm/` (the GM agent: contract, turn and lifecycle inputs, context packet, prompt resolver, GM session)
- `src/use-cases/studio/draft-agent.ts` (the campaign draft agent)
- `src/use-cases/tool-server/launch.ts` and `turn-context-file.ts` (the MCP server launch and the turn context file)

Responsibilities:

- one provider-neutral port; the adapter for the configured provider is picked in one place
- agents live with the use case that uses them and build provider-neutral instructions and inputs
- the Codex adapter adds its preamble, sets up the thread and the workspace, and reaches the tools through the MCP server process
- how to add a provider: `docs/architecture/ai-adapters.md`

### Deterministic Engine

- `src/domains/actors/` (characters, resources, effects, recovery, advancement, owned collections, encounter entities)
- `src/domains/resolution/` (including dice)
- `src/domains/cadence/`
- `src/domains/narrative/`
- `src/domains/rules/`
- `src/domains/campaign/checkpoints.ts`
- `src/tools/` (one tool class per area, whose `@Tool` methods are the MCP tools; `ToolsModule` builds them at session scope, with the registry over every tool)
- `src/use-cases/tool-server/` (`openSessionToolRegistry` and the persistent tool registry for the MCP server process)
- `src/apps/mcp-server/` (`server.ts` and the `main.ts` process entry point)

Responsibilities:

- dice
- character runtime and reconciliation
- structured resolution
- resource/effect/recovery state
- cadence and progression state
- scene state
- checkpoints
- rules lookup
- deterministic state mutation
- bounded narrative context assembly

### Module System

- `src/domains/game-system/` (public API in `index.ts`): `discovery.ts`, `module-loader.ts`, `module-root.ts`, `types.ts`, `validation/`, `capabilities.ts`
- `src/domains/actors/ports.ts` (the advancement-derived-state provider contract) and `src/domains/actors/advancement/` (`withLookupCheck`, resolving a provider in a registry, and a provider's default lookup)
- `src/plugins/` (system-specific code, one folder per plugin: `dnd5e-srd-v1/` is the advancement provider of the D&D 5e SRD modules)
- `src/use-cases/scopes/advancement-providers.ts` (the built-in advancement provider registry)
- `src/use-cases/authoring/` (`module:check`, and module examples: loading, validation and the runner in `examples/`)
- `src/apps/module-check/` (the `npm run module:check` process)

Responsibilities:

- discover installed systems
- validate module manifests and rule files
- validate authoring-only examples, in `use-cases/authoring/` only, after the module has loaded
- contain module roots inside `systems/`
- keep system-specific code out of the core: it lives in `src/plugins/` and is registered at wiring time. `src/use-cases/scopes/advancement-providers.ts` assembles the built-in provider registry once, the use-case entry points (the facade, the MCP tool server, `module:check`) pass it down, and module validation and the derived-state service receive it. A module naming a provider the registry lacks fails validation

### Policy And Prompts

- `src/domains/campaign/policy/`
- `src/use-cases/live-session/gm/prompt-resolver.ts`

Responsibilities:

- load versioned campaign policy
- resolve layered prompt fragments
- keep locale and DM-style files outside code

### Persistence And Audit

- `src/infra/db/` (connection, row parsing, migrations)
- repositories, each in the domain that owns it
- `src/domains/audit/` (event log, turns, explanations, owner audit)
- `src/use-cases/live-session/gm/context-packet.ts` (context packet)

Responsibilities:

- SQLite schema and repositories
- event log and context packet
- owner-visible hidden mechanics
- narrative ref catalog plus current-state tables
- turn explanations linked to policy version and optional state ids

## Data Ownership

### SQLite Owns

- campaigns
- sessions
- scene state
- character summaries and runtime character state
- cadence state and progression records
- narrative refs and narrative state
- canon entries
- checkpoints
- event log
- turn explanations
- indexed rules sections

### Files Own

- system modules
- prompt fragments
- campaign policy files
- campaign draft artifacts

## Prompt Resolution

Prompt fragments resolve in this order:

1. campaign override
2. system locale fragment
3. system default locale fragment

This applies to GM contract, narration, and rules/rulings fragments.

## Policy Resolution

Each campaign stores an active policy version in the database. The matching file is loaded from:

- `campaigns/<campaign-id>/policy/policy.vN.yaml`

Policy controls objective runtime settings such as DC display and hidden rolls, and also prompt-guided settings such as fail-forward and DM style.

## Narrative Resolution Boundary

Narrative state is projected into the GM context packet, but the core resolution engine does not consult narrative tables directly in `v1`.

The intended split is:

- narrative state owns structured fictional context
- resolution owns deterministic evaluation
- audit/explanations record the causal link when narrative state influences a ruling

## Rules Lookup

Rules are indexed from the active module into SQLite FTS. Searches must remain scoped to the active pack id to avoid cross-system leakage.

## Audit Model

Every event log entry carries a visibility tag:

- `public`
- `gm_hidden`
- `owner_audit`
- `reveal_later`

`/audit` should surface durable non-public entries for the current session.

`/explain-turn` should surface durable explanation entries for a specific recorded turn, including linked state ids when available.
