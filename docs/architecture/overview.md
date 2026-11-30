# Architecture Overview

## Runtime Shape

The product uses one authoritative GM runtime for narration and pacing, with deterministic local tools for persistent mechanics and state.

High-level loop:

1. terminal input arrives at the TUI (`apps/tui/src/`); its controller parses slash commands (`commands/`) and calls typed operations on the `Storywarden` facade or a `SessionHandle` (`libs/play/`); free text becomes a GM turn
2. opening the live session (`OpenLiveSessionCommand`, `libs/play/src/application/commands/open-live-session.handler.ts`) loads the campaign, its pinned system module, policy and prompt bundle, closes what an earlier process left in progress in the session (`CloseAbandonedProgressCommand`), and opens the GM; each turn is `PlayTurnCommand` (`play-turn.handler.ts`), the internal GM's turn: it begins the turn (`BeginGmTurnCommand`), runs the GM on the turn's brief and completes the turn with the narration (`CompleteGmTurnCommand`); the opening and the wrap-up go the same way
3. `GetTurnContextQuery` (`libs/play/src/application/queries/get-turn-context.handler.ts`) assembles a context packet, and `gm/gm-brief.ts` makes it the GM brief: the standing instructions, the packet and the player's input
4. the GM runs on the configured provider's API (`STORYWARDEN_PROVIDER`: OpenAI or Anthropic) with the brief rendered as its input
5. the GM calls the deterministic tools, in the app's own process, when mechanics or durable state are involved; each call runs as a turn change (`GmToolRegistries`), so its events carry the turn in progress, and one that writes during the opening or the wrap-up opens an implicit turn first
6. tool results persist to SQLite
7. the use case returns typed results; the TUI presenters turn them into player-facing text

From an MCP client, such as Claude Desktop, the client's model is the GM:

1. the client starts the MCP server (`apps/mcp-server/`) with no required argument; it opens the per-user database and lists every tool at once
2. the model lists systems and campaigns, creates or chooses a campaign, adds a character and opens the campaign's session with play's host tools (`libs/play/src/presenters/mcp/`); the connection, which the server holds, keeps the campaign and the open session
3. `open_session` hands the model the GM protocol, the standing GM instructions (`GetGmSessionBriefQuery`: the contract, the module's prompts and resolution profiles, the policy) and the story so far, once; MCP mode relies on tool results alone, because Claude Desktop drops a server's `instructions`
4. the model narrates the opening (`begin_session_opening`, `record_session_opening`), then for each player message begins a turn (`begin_turn`, which returns the turn's context packet), calls the session tools for mechanics and state, and completes the turn with its narration (`complete_turn`); the wrap-up (`begin_session_wrap_up`, `record_session_wrap_up`) ends the session. These dispatch the same engine operations the internal GM's compositions run
5. each session tool runs as an external GM's call, through `GmToolRegistries` as the internal GM's tools do, in the turn in progress; one that writes outside a begun turn opens an implicit turn first, so its events carry a turn
6. the client keeps the chat; Storywarden keeps the state. A new chat picks the session up from the stored turns, and hidden results stay hidden only because the GM is told not to reveal them

## Major Subsystems

The workspace layout is in `docs/architecture/design.md`, section 1. Which project may import which, and the layer rule inside a library, are in its sections 1.4 and 1.6; what each library owns is in section 2.1.

### Use Cases

- `libs/play/src/index.ts` (public API) and `libs/play/src/application/storywarden/` (`StorywardenService`, whose `open()` hands out the `Storywarden` facade on the application context the app created)
- `libs/play/src/application/commands/` and `queries/` (play's commands and queries: opening a live session; the GM turn, the opening and the wrap-up as operations any GM drives, a brief and then a command that records the narration, with the internal GM's compositions around them; campaign drafts, the turn explanation and the GM's context), `libs/play/src/domain/` (the rules of a live session's turn in progress), `libs/play/src/application/live-session/` (`LiveSessions`, the session handles, the live sessions' runtimes with their turns in progress, the startup step and the GM agent with its brief builder), and `libs/play/src/testing/live-session.ts` (`createLiveSession`, a live session in an application context of its own, for specs)
- `libs/play/src/play.module.ts` (`PlayModule`, the root Nest module of the runtime: the core modules, every context module, the context port bindings and play's own providers); the apps import it into their own root modules, and specs create its application context with `createPlayApplication` (`libs/play/src/testing/play-application.ts`)
- `libs/play/src/application/play-contexts.ts` (the campaign and session context values the services and tools take)
- `libs/play/src/application/characters/` (`CharacterHandles`, which hands out `CampaignCharacters`)
- `libs/play/src/application/studio/` (the campaign studio: the draft's schema and check, its brief, and the draft agent; `GetCampaignDraftBriefQuery` and `SubmitCampaignDraftCommand` let any model write a draft, and `DraftCampaignCommand` runs them with the draft agent)
- `libs/play/src/application/api/` (contract types)
- `libs/play/src/application/tool-server/` (`TOOL_PROVIDERS`, `ToolRegistries`, and `GmToolRegistries`, the tools of a live session's GM, internal or external, where a call of a tool that writes outside any turn opens an implicit turn)
- `libs/play/src/application/module-examples/` (the module example runner, which only specs import)

Responsibilities:

- session boot
- context assembly
- campaign draft generation
- rules lookup, checkpoints, policy, audit and turn explanation
- character import, export, reload and prompt-assisted creation

Use cases are typed operations. They format no player text and know no slash syntax. Expected failures return `{ ok: false, error }` data.

### Apps

- `apps/tui/src/` (the ink terminal app: `commands/`, `controller/`, `presenters/`, components, hooks; `main.tsx` is the process entry point of `npm run dev`)
- `apps/mcp-server/src/` (the MCP stdio server process an MCP client starts with no required argument, whose model is the GM: `main.ts`, `launch.ts`, `parse-mcp-server-args.ts`, `server.ts`, the root module `McpServerModule.forRoot(paths)` in `mcp-server.module.ts`, and `StdioServer`, the thin wrapper over the MCP SDK, which holds the tools of its client's connection)
- `apps/module-check/src/` (`npm run module:check`: `main.ts`)

Each app is a thin client: the TUI uses `@storywarden/play`; the MCP server runs on an application context of its own root module, which imports `PlayModule`, and serves play's host tools and the session tools to its client's connection (`HostToolRegistries`); `module-check` uses `@storywarden/game-systems`; and all three take helpers from `@storywarden/shared/util`. An app's process entry point is its `main.ts` (`main.tsx` for the TUI), which starts the app only when Node runs it as the program, through a symbolic link too (`runsAsProgram` from `@storywarden/shared/process`). rolldown bundles each entry into `apps/<app>/dist/main.js`, and the apps run from those bundles: `node apps/mcp-server/dist/main.js` starts the MCP server. The TUI and `module-check` resolve the paths they run with from their own location and pass them in (the TUI's `AppPaths`); the MCP server reads them from its arguments, and resolves them the same way when its arguments leave them out. Both the TUI and the MCP server open the database in one data directory per user, which core's `resolveDataDir` finds (`STORYWARDEN_DATA_DIR`, or `Storywarden` in the operating system's data folder). A web app is not built yet; it would live in `apps/web/`.

Responsibilities:

- slash-command parsing and routing
- the campaign creation dialog
- presenters that turn use-case results into player text

### AI Runtime And Agents

- `libs/core/src/ai/agent-runtime.port.ts` (the `AgentRuntime` port: agent sessions with tools, and structured `generate`) and `libs/core/src/ai/structured-output.ts` (`StructuredOutputError`, the port's error for a reply without usable output, and `parseStructuredOutput`, which every adapter reads a structured reply with)
- `libs/core/src/ai/ai-config.ts` with each provider's reader (`openai-config.ts`, `claude-config.ts`), and `libs/core/src/ai-providers/create-agent-runtime.ts` (the `AiConfig` union, read from `STORYWARDEN_PROVIDER`, which has no default, and the adapter choice), and the modules an app passes to `PlayModule` as its runtime: `libs/core/src/ai-providers/ai.module.ts` (`AiModule`, the TUI's: the configured provider's adapter, and a failed bootstrap without a provider) and `libs/core/src/ai/agent-runtime.module.ts` (`AgentRuntimeModule.forRuntime`, the MCP server's, with `UnconfiguredAgentRuntime`, which rejects every run; the server's bundle carries no provider SDK)
- `libs/core/src/ai-providers/adapters/openai/` (the OpenAI API adapter on the Responses API: the session's tool loop and client-side history, and structured `generate`), with the provider-neutral helpers `libs/core/src/ai/json-schema.ts` and `libs/core/src/ai/agent-tool-call.ts`
- `libs/core/src/ai-providers/adapters/claude/` (the Claude adapter on the Messages API: the session's tool loop and append-only history, and structured `generate`), on the same helpers
- `libs/play/src/application/live-session/gm/` (the GM agent: contract, turn and lifecycle inputs, context packet, GM session) and `libs/play/src/infrastructure/prompt-bundle.loader.ts` (its prompt bundle loader)
- `libs/play/src/application/studio/draft-agent.ts` (the campaign draft agent, which writes the draft from the same brief an external model gets)

Responsibilities:

- one provider-neutral port; the adapter for the configured provider is picked in one place
- agents live with the use case that uses them and build provider-neutral instructions and inputs
- the OpenAI adapter calls the session's tools in process, keeps the session's history client-side and sends it with every request (`store: false`)
- the Claude adapter calls the session's tools in process, keeps each session's message history itself, append-only, and lets the API compact a long one
- how to add a provider: `docs/architecture/ai-adapters.md`

### Deterministic Engine

- `libs/characters/` (characters, resources, effects, recovery, advancement, owned collections, encounter entities)
- `libs/checks/` (checks, saves, attacks and contests, and dice)
- `libs/combat/` (combat, initiative, time, travel and rest, and their progression records)
- `libs/narrative/`
- `libs/rules/`
- `libs/campaigns/src/infrastructure/persistence/drizzle-checkpoint.repository.ts`
- each library's `src/presenters/mcp/` (one tool class per area, a provider of the library's module, whose `@Tool` methods are the MCP tools and take the session of each call) and `libs/core/src/mcp/` (the `@Tool` decorator, the tool registry and the tool contract)
- `libs/play/src/application/tool-server/` (`TOOL_PROVIDERS`, the tool classes in registration order, `ToolRegistries`, the registry over the tool providers of the application context, and `GmToolRegistries`, which runs each tool call of the session's GM, internal or external, as a turn change, in an implicit turn when it writes outside a turn)
- `libs/play/src/presenters/mcp/` (play's host tools for an MCP client, which take the client connection, `HostConnection`, instead of a session: list systems and campaigns, create and choose a campaign, its characters and templates, a character draft, open the campaign's session, show what the connection plays and end a session that keeps failing to open, narrate its opening, its turns and its wrap-up, and write a campaign draft; `GM_PROTOCOL`, how the model drives a session; and `HostToolRegistries`, which binds them and every session tool to a new connection)
- `apps/mcp-server/src/` (`StdioServer`, which registers its connection's tools with the MCP SDK, sends the server's `instructions` and marks hidden results for the model only, `server.ts` and the `main.ts` process entry point)

Responsibilities:

- dice
- character runtime and reconciliation
- structured resolution
- resource/effect/recovery state
- combat, time and progression state
- scene state
- checkpoints
- rules lookup
- deterministic state mutation
- bounded narrative context assembly

### Module System

- `libs/game-systems/` (public API in `src/index.ts`): `infrastructure/module-discovery.ts`, `infrastructure/system-module.loader.ts`, `infrastructure/module-root.ts`, `infrastructure/system-module-inspection/`, `application/system-module.types.ts`, `domain/capability.types.ts`
- `libs/characters/src/application/ports/advancement-providers.port.ts` (the advancement-derived-state provider contract and the `AdvancementProviders` port), `characters-system-source.port.ts` (the module definitions characters reads) and `character-rules-lookups.port.ts` (the advancement lookup of a pin), and `libs/characters/src/application/advancement/` (`withLookupCheck`, resolving a provider in a registry, and `createAdvancementLookup`, the lookup a module's provider builds from the module's compendium)
- `libs/plugins/` (system-specific code, one library per plugin: `srd5e-v1/`, `@storywarden/plugin-srd5e-v1`, is the advancement provider of the 5e SRD modules)
- `libs/game-systems/src/game-systems.module.ts` (`GameSystemsModule`), `infrastructure/built-in-advancement-providers.ts` (the built-in advancement provider registry, `BuiltInAdvancementProviders`) and `infrastructure/game-system-registry.ts` (`GameSystemRegistry`, which loads each installed module once per process)
- `libs/game-systems/src/application/authoring/` (`module:check`, and module examples: loading and validation in `examples/`) and `libs/play/src/application/module-examples/` (the example runner)
- `apps/module-check/src/` (the `npm run module:check` process)

Responsibilities:

- discover installed systems
- validate module manifests and rule files
- validate authoring-only examples, in `libs/game-systems/src/application/authoring/` only, after the module has loaded
- contain module roots inside `systems/`
- keep system-specific code out of the core: it lives in `libs/plugins/` and is registered at wiring time. Game-systems is the one library that imports a plugin: `libs/game-systems/src/infrastructure/built-in-advancement-providers.ts` assembles the built-in provider registry, `BuiltInAdvancementProviders`, a provider of `GameSystemsModule`. `GameSystemRegistry` validates every module it loads against it, and characters' derived-state service receives it through characters' `AdvancementProviders` port, which play's `ContextPortsModule` binds to it. A module naming a provider the registry lacks fails validation

### Policy And Prompts

- `libs/campaigns/src/domain/policy/` and `libs/campaigns/src/infrastructure/campaign-policy.loader.ts`
- `libs/play/src/infrastructure/prompt-bundle.loader.ts`

Responsibilities:

- load versioned campaign policy
- resolve layered prompt fragments
- keep locale and DM-style files outside code

### Persistence And Audit

- `libs/core/src/database/` (`DatabaseModule`, which opens and migrates the one connection of an application context and closes it with the context, and provides the Drizzle client on it; the transaction runner, the Drizzle schema of every context's tables in `schema/`, Drizzle queries and row parsing, and the migrations in drizzle-kit's folder format with their runner)
- `libs/core/src/config/` (`ConfigModule`, which provides the configuration read from the environment)
- repositories, each in the library that owns it
- `libs/audit/` (event log, turns, explanations, owner audit)
- `libs/play/src/application/live-session/gm/context-packet.ts` (context packet)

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
- combat and time state, and progression records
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

The engine's own GM contract (`buildGmContract`) is not a fragment: it lives in code and opens every GM's standing instructions, ahead of the fragments, so a campaign override cannot replace it. It holds the rules every module shares, such as that the play mode and the policy summary outrank free text replayed from the session.

## Policy Resolution

Each campaign stores an active policy version in the database. The matching file is loaded from:

- `campaigns/<campaign-id>/policy/policy.vN.yaml`

Policy controls objective runtime settings such as DC display and hidden rolls, and also prompt-guided settings such as fail-forward and DM style.

A policy change runs under a guard its client chooses. The TUI's `/policy` has full control. The MCP server's owner tools run under the kid safety floor: a draft or an activation may raise `tone.kidSafetyLevel` or keep it, never lower it, because a request in the chat, where the player may be a child, can steer the client's model. The owner lowers it in the TUI or in the policy file.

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

`/audit` should surface durable non-public entries and every roll, public ones too, for the current session, each entry of a turn with the turn's id. Over MCP, the owner's tool `get_owner_audit` returns the same entries, and `explain_turn` answers as `/explain-turn` does.

`/explain-turn` should surface the same entries for a specific recorded turn: its durable explanation entries, including linked state ids when available, and its rolls and hidden events that no explanation covers.

A tool that writes, called by the session's GM outside any turn, opens an implicit turn, so its events still carry a turn: an external GM's call at any time, and the internal GM's during the opening and the wrap-up. A read-only tool opens none: it changes nothing, and only the rules lookup logs, with no turn. The implicit turn has no player input and no GM response; its `implicit_turn_opened` entry, for the owner's audit, names the tool that opened it, so `/audit` and `/explain-turn` show it. It ends when the GM next begins a turn, opens or wraps up the session (`docs/architecture/design.md`, 7.6).
