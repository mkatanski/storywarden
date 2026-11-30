# SW-54: provider-neutral AI runtime port with a Codex adapter

Linear: SW-54 (Code quality and architecture). Follow-ups filed during the design: SW-57 (character suggestions through the port), SW-58 (serve the tools from the session process over HTTP MCP).

## Intent

The GM runs only on the Codex SDK, and Codex details leak into config, prompts, tools and two use cases. We want it to be obvious how to add another provider later, for example Claude, without building that adapter now.

SW-54 is a refactor. Players see no new behaviour. The only text that changes is the instructions the model receives, and only in wording (see "Prompts").

The user also wants the code base to move step by step towards DDD and a NestJS-like module structure. This design takes one step in that direction: the AI provider becomes infrastructure, and every agent lives with the use case that uses it. A full move to Nest-style modules is out of scope.

## Goals

- One port for running agents, with two capabilities: an agent session that calls tools, and one-shot structured generation.
- The port does not assume who keeps the conversation history or how tools reach the model. A stateful runtime (Codex thread, Claude Agent SDK session) and a stateless one (Claude Messages API with the Tool Runner) both fit.
- Codex is the only adapter. One function picks the adapter from config.
- Config is a union with one variant per provider. Each adapter owns its config schema and its env reader.
- Prompts and instructions do not depend on a provider.
- Tool definitions do not know about MCP. `mcp/` is only a transport that serves the registry over stdio.
- Tests drive the model through one scripted runtime instead of five injection points.
- A short doc explains how to add an adapter.

## Non-goals

- A working Claude adapter.
- An LLM behind character suggestions (SW-57).
- Removing the separate MCP server process or the turn context file (SW-58).
- Renaming env variables, the data file or the `codex-dm` names (SW-30).
- Moving the rest of `src/` towards Nest-style modules.

## Anti-goals

These would make the work a failure even if it compiles:

- A port shaped exactly like Codex, so a second adapter would have to change the port.
- An adapter that knows about the GM, campaigns or turns.
- A changed tool contract: the `tools/list` snapshot (`tests/mcp/__snapshots__/tools-list.json`) and tool error texts stay byte-identical.
- Lost instruction text: every sentence the Codex model receives today still reaches it.

## Constraints

- Layer rules in `eslint/boundaries.mjs`. `infra/` may import only `shared/`, and npm packages.
- `index.ts` files only re-export. No `any`, no eslint-disable, 150 lines per function and 400 per file in `src/`.
- CI: `npm run format:check`, `npm run lint`, `npm run check`, `npm test`, `npm run module:check`.
- Codex cannot be run live on this machine because it is not logged in. Live verification of the prompt changes is a manual step for the user.

## Approaches

### How tools reach the model

- **A. The port carries both tool paths; Codex keeps the separate MCP process (chosen).** An agent session gets the tools as in-process callables and, optionally, as a stdio MCP server launch. Codex uses the launch, as today. The scripted test runtime and a future Messages API adapter use the in-process tools. A Claude Agent SDK adapter can use either. The production path does not change.
- **B. Only in-process tools cross the port; the Codex adapter serves them over a loopback HTTP MCP server from the session process.** Codex supports streamable HTTP MCP servers (`[mcp_servers.<name>]` with `url` and `bearer_token_env_var`). This removes the second process, the second SQLite connection and the turn context file. It changes the production path, opens a local port, and it is unverified whether Codex reaches loopback with network access off. Filed as SW-58.
- **C. Keep `GmRuntime { runTurn, runLifecycle }` with GM contexts and add a separate generation port (rejected).** The adapter would still build the GM prompt, and every new adapter would repeat it.

The user chose A and asked for B as a separate issue.

### Where the code lives

Considered and rejected:

- `src/agents/gm/` with the runtime next to the agents: the runtime looks like one more agent.
- `src/agents/` and `src/agent-runtime/` at the top level: two top-level folders for one concern.
- `src/ai/{agents,runtime}/`: groups by technology. In DDD and Nest, features own their agents and AI is infrastructure, like the database. A later move to Nest-style modules would split it again.
- `src/gm/` kept at the top level next to `src/infra/ai/`: the top level holds kinds of code (`entrypoints`, `apps`, `use-cases`, `domains`, `infra`, ...), and every future agent would land next to `gm/`.

Chosen: the runtime goes into `src/infra/ai/`, and **an agent lives with the use case that uses it**. Today only `use-cases/live-session/` uses `gm/`, and `use-cases/studio.ts` uses the Codex client for drafts.

## Design

### Layout

```
src/infra/ai/
  runtime.ts                 the port: AgentRuntime, AgentSession, AgentTool, AgentToolAccess, ...
  config.ts                  AiConfig union, loadAiConfig(env)
  create-agent-runtime.ts    the one place that picks the adapter from AiConfig
  adapters/codex/            Codex SDK adapter, its config schema and env reader
src/use-cases/live-session/gm/
                             the GM agent: contract, turn and lifecycle instructions, context
                             packet, prompt resolver, the GM session wrapper
src/use-cases/studio.ts      createLocalStudio, path and exports unchanged
src/use-cases/studio/        the campaign draft agent: prompt, output schema, generator
src/composition/             MCP server launch and turn context file helpers (see below)
```

`src/gm/` is removed, with its `#gm/*` alias and its `LAYER_RULES` entry. No new top-level folder is added. Tests move to mirror the new paths (`tests/infra/ai/...`, `tests/use-cases/live-session/gm/...`).

The layer rules already enforce the main boundary: `infra/` cannot import `use-cases/`, so the runtime cannot know its agents.

### The port (`src/infra/ai/runtime.ts`)

Types, as a sketch. The builder may rename members but keeps their meaning.

```ts
/** A tool the model may call, already bound to its context. `RegisteredTool` fits it structurally. */
type AgentTool = {
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodObject;
  readonly output: z.ZodObject;
  invoke(rawInput: unknown): Promise<Record<string, unknown>>;
};

/** The same tools served by a separate stdio MCP process, for runtimes that only take MCP servers. */
type McpStdioServer = { readonly name: string; readonly command: string; readonly args: readonly string[] };

type AgentToolAccess = {
  readonly tools: readonly AgentTool[];
  readonly mcpStdio?: McpStdioServer;
};

type AgentSessionSpec = {
  /** Stable instructions for the whole session (system or developer prompt). */
  readonly instructions: string;
  readonly toolAccess: AgentToolAccess;
  /** A private directory the runtime may write to for this session. */
  readonly workDir: string;
};

type AgentSession = {
  /** Sends one input, lets the model call tools, and returns its final text (possibly empty). */
  run(input: string): Promise<string>;
};

type StructuredRequest<S extends z.ZodType> = {
  readonly instructions?: string;
  readonly input: string;
  readonly output: S;
};

type AgentRuntime = {
  /** Provider and model, for display (`LiveSession.model`). */
  readonly description: { readonly provider: string; readonly model: string };
  openSession(spec: AgentSessionSpec): AgentSession;
  /** Returns output parsed and validated with `request.output`; throws when it does not validate. */
  generate<S extends z.ZodType>(request: StructuredRequest<S>): Promise<z.output<S>>;
};
```

Semantics:

- The port never passes conversation history. A stateful adapter may keep its own thread inside an `AgentSession`. A stateless adapter sends each `run` on its own. That works because the GM input already carries the recap and the last four dialogue lines (`ContextPacket.recap`, `recentDialogue`).
- `run` returns the model's final text as is. Agents decide what an empty reply means, so the existing error texts stay in the GM agent.
- `generate` uses the schema twice: the adapter converts it to JSON Schema for the provider, then validates the reply with it.
- `AgentTool` is defined in the port and not imported from `tools/`, so `infra/` keeps depending only on `shared/`.

### Codex adapter (`src/infra/ai/adapters/codex/`)

This holds today's `codex-sdk.ts` and the provider part of `codex-gm.ts`.

- `openSession(spec)` creates a Codex client whose config carries `developer_instructions` (the Codex preamble followed by `spec.instructions`) and, when `spec.toolAccess.mcpStdio` is set, `mcp_servers.<name>` with its command and args. It writes `AGENTS.md` (the same text) into `<workDir>/codex/`. It starts the thread on the first `run` and reuses it afterwards, with the same thread options as today: approval `never`, sandbox `read-only`, network off, `skipGitRepoCheck`, working directory `<workDir>/codex`, and model and reasoning effort from config.
- The adapter ignores `toolAccess.tools`, because Codex reaches the tools through MCP. If `mcpStdio` is missing it throws: Codex cannot call in-process tools.
- `generate(request)` starts a thread like the studio does today, in `process.cwd()` with a read-only sandbox and network off. It passes `outputSchema` from `z.toJSONSchema(request.output)`, parses the final response as JSON and validates it.
- **The Codex preamble** is a fixed text owned by the adapter. It holds the sentences that only make sense for a coding agent with a workspace and a shell (see "Prompts").
- The test seam stays: the adapter factory takes an optional Codex client factory, as `createCodexGmRuntime` does today (third argument). `tests/support/scripted-codex.ts` keeps using it.

### Config

- `AiConfig` is a union with one member per provider and a `provider` discriminant. Today it has one member:
  `{ provider: 'codex'; auth: { kind: 'subscription' } | { kind: 'api_key'; apiKey: string }; model: string; reasoningEffort: CodexReasoningEffort }`.
- Every member has a `model: string`, which `LiveSession.model` and `AgentRuntime.description` read.
- The Codex adapter owns its zod schema, its reasoning effort enum (the type test against `@openai/codex-sdk` moves with it) and its env reader.
- Env variables keep their names and values: `CODEX_DM_PROVIDER` (`codex_subscription` maps to subscription auth, `openai_api` to API key auth), `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_REASONING_EFFORT`, with the same defaults and error messages. `loadAiConfig(env)` reads `CODEX_DM_PROVIDER` and hands the env to the reader of the adapter that owns that value.
- `AppConfig` becomes `{ dataDir: string; ai: AiConfig }`, and `loadConfig(env)` stays the single entry point.
- `createAgentRuntime(config: AiConfig): AgentRuntime` switches on `config.provider`. Adding a provider means a new union member, a new adapter folder and one `case`.

### Agents

**GM (`use-cases/live-session/gm/`).** It moves from `src/gm/`: `instructions.ts`, `types.ts` (`GmRunContext`, `GmLifecycleContext`), `context/context-packet.ts` and `prompts/prompt-resolver.ts`. It also takes over the turn and lifecycle input builders from the Codex adapter (`buildGmTurnInput`, `buildGmLifecycleInput`).

A GM session wrapper opens one `AgentSession` per live session:

- `instructions` is the GM contract.
- `toolAccess` holds the live session's registry tools plus the MCP launch.
- `workDir` is `<dataDir>/runtime/<campaignId>/<sessionId>`, so the Codex workspace stays at today's path, `<workDir>/codex`.

Before every run the wrapper writes the turn context file, exactly as the Codex adapter does today: `{ turnId, policyVersionId }` for a turn and `{}` for a lifecycle run. It keeps today's empty-reply errors ("GM run completed without a text response", "GM lifecycle run completed without a text response").

`use-cases/live-session/gm-runtime.ts` and its lifecycle-to-turn adapter go away.

**Campaign drafts (`use-cases/studio/`).** The draft prompt (`buildStudioPrompt`), the draft schema (now zod) and a generator built on `runtime.generate`. `createLocalStudio` takes the runtime instead of building a Codex client. It keeps the `slugifyTitle` step and the "Campaign studio did not return a draft" check for blank titles or synopses. The domain port `generateDraft` in `domains/campaign/drafts/studio-service.ts` does not change.

**Character suggestions.** SW-54 adds nothing beyond the generic `generate`. The default stays `{}`. SW-57 adds the agent next to `use-cases/characters/`.

### Tool access and the MCP process

- The live session builds `AgentToolAccess` from its registry (`registry.tools`) and from an MCP launch built in `composition/`.
- `composition/` gets the MCP server process helpers:
  - `buildMcpServerLaunch(options)`, today's `buildMcpServerConfig` args with the tsx loader, entrypoint path, data file, systems root, ids and turn context file;
  - the argument parser now in `entrypoints/mcp-server.ts`;
  - the turn context file writer, next to the existing reader `readTurnContextMetadata` (moved out of `persistent-tool-registry.ts`).

  The entrypoint calls the parser. A test checks that the parser reads back what the builder writes.
- The MCP server name stays `codex_dm`, so the tool names Codex shows the model do not change.
- `src/mcp/server.ts` stops re-exporting tool schemas (`resolutionResultSchema`, `runtimeStateEnvelopeSchema`, ...); the two tests that import them switch to `#tools/...`.

### Tools without MCP

`tools/define-tool.ts` stops importing `getParseErrorMessage` from `@modelcontextprotocol/sdk`. It gets its own formatter with the same output:

- one line per zod issue: the message, then ` at <dot path>` when the path is not empty;
- the same fallbacks.

A test pins the text for a nested path, an array index and a root-level issue. Comments that describe tools in terms of MCP move to `mcp/`, or describe the in-process contract instead.

### Facade and options

- `LiveSessionOptions` and `StorywardenOptions` lose `createGmRuntime`, `runNarration`, `runLifecycleNarration` and `generateDraft`, and gain `agentRuntime?: AgentRuntime`.
- `openStorywarden` creates the runtime once per facade (`options.agentRuntime ?? createAgentRuntime(config.ai)`) and passes it to every session and studio it opens.
- `createLiveSession` and `createLocalStudio` do the same when called directly, as tests do.
- `generateCharacterSuggestion` stays as an option until SW-57. It is the one remaining test seam, because no character agent exists yet to script.

### Scripted runtime for tests (`tests/support/scripted-agent-runtime.ts`)

An `AgentRuntime` with no model:

- **Sessions** replay queued runs. Each run has optional expected input fragments, tool calls (name and arguments) and a reply. A run can also be a function of the input, for tests that echo, or a thrown error. The runtime executes tool calls in process through `spec.toolAccess.tools`, so tool events carry the live session's turn metadata.
- **`generate`** replays queued outputs and validates them with the request's schema.
- **Recording.** It records opened session specs, inputs and tool calls with their results.
- **Strictness.** An unscripted call fails with the input in the error message.

Every test that injected `runNarration`, `runLifecycleNarration`, `createGmRuntime` or a use-case `generateDraft` moves to it. That is about 20 files. `tests/domains/campaign/drafts/studio-service.test.ts` keeps its `generateDraft`, because that is the domain port.

`tests/e2e/golden-session.test.ts` and `tests/mcp/server-stdio.test.ts` keep `scripted-codex.ts`. They test the Codex adapter, the real MCP process, the turn context file and SQLite together.

### Prompts

The rule: a sentence that only makes sense for Codex (a coding agent with a workspace and a shell) moves into the Codex preamble, and everything else stays in the GM agent. No sentence is dropped.

Today Codex reads the GM contract from `developer_instructions`, and the contract plus three more lines from the workspace `AGENTS.md`. Each turn and lifecycle input repeats the contract.

- To the Codex preamble: "You are not acting as a coding assistant in this runtime." and "Do not inspect files, run shell commands, or modify the workspace." (both from the GM contract), plus "Prefer the available MCP tools over any local command." (from `AGENTS.md`).
- "This workspace exists only to run a tabletop session." (from `AGENTS.md`) becomes the generic preamble line "This workspace exists only to run this session." The contract's first line ("You are the sole GM for a local tabletop session.") still names the tabletop.
- "Respond to the player in immersive plain text." (from `AGENTS.md`) goes into the GM session's `instructions`, after the contract. It is not repeated in each turn input, which already asks for an immersive plain-text reply.
- So the GM session's `instructions` are the contract plus that line. The Codex adapter sends the preamble followed by those instructions as `developer_instructions` and writes the same text to `AGENTS.md`. As a result, the contract and the reply line now also reach `developer_instructions`, where only the contract was before.
- In the GM input, "Use MCP tools before stating any durable state change or rule outcome." becomes "Use tools before stating any durable state change or rule outcome."
- Everything else keeps its wording. Order may change only where text moves into the preamble.

The PR lists the old and new full text that Codex receives for one turn. The user checks one live session by hand.

### Layer rules and docs

**Layer rules.** In `eslint/boundaries.mjs`, remove `gm` from `LAYER_RULES` and from the `use-cases` list. In `package.json`, remove `#gm/*`. `docs/architecture/invariants.md` and `tests/architecture/` follow.

**Docs.**

- Update `AGENTS.md`: Key Paths, and the "inspect these tests" lists that name `tests/gm/...`.
- Update `docs/architecture/overview.md`, `docs/codex-runtime-notes.md` (paths, and where the preamble now lives), `docs/billing-and-auth.md` (paths and the config shape) and `docs/testing.md` (scripted runtime).
- Add `docs/architecture/ai-adapters.md`, "How to add an AI adapter". It covers:
  - implementing `AgentRuntime`;
  - owning the config schema and env reader;
  - the union member and the `case` in `createAgentRuntime`;
  - choosing a tool path (in-process tools or `mcpStdio`);
  - history (stateful thread or stateless runs);
  - structured output through the schema;
  - how to test the adapter;
  - a short note on how a Claude Messages API adapter (zod tools fit the Tool Runner; structured output through `output_config.format`) and a Claude Agent SDK adapter (MCP servers) would map onto the port.

## Verification

- The full CI set passes.
- The `tools/list` snapshot is unchanged.
- The tool error texts are unchanged, and a test pins them.
- Codex adapter tests check:
  - session: client config (`developer_instructions`, `mcp_servers`), the `AGENTS.md` text, thread options, the thread reused across runs, an error without `mcpStdio`;
  - generate: the JSON Schema sent for the draft schema equals today's literal, the reply is parsed and validated, and an invalid reply is rejected.
- Config tests: today's `env.test.ts` cases, reshaped to `config.ai`.
- `golden-session` and `server-stdio` still pass through the real MCP process.
- A scripted-runtime test runs a turn with an in-process tool call and checks that the tool event carries the turn id.
- By hand (user): one live Codex session, opening, one turn with a tool call, wrap-up.

## Decided with the user

- Approach A. B is SW-58.
- Character suggestions get only a place in the port; the implementation is SW-57.
- A scripted test runtime; all tests move to it in SW-54, and the old options are removed.
- The runtime lives in `infra/ai/`. Every agent lives with the use case that uses it, and `src/gm/` disappears.
- The move towards Nest-style modules is a separate, later piece of work.

## My calls (please check)

- Env variable names and values stay; renaming belongs to SW-30.
- `generateCharacterSuggestion` stays as the one remaining test seam until SW-57.
- `generate` for drafts keeps running Codex in `process.cwd()`, as today.
- The MCP launch and the turn context file helpers go to `composition/`, not `mcp/`. That way `use-cases/` needs no new layer dependency, and the reader and writer of the file sit together.
- The MCP server name stays `codex_dm`.
- `mcp/server.ts` stops re-exporting tool schemas.
- The two GM-flavoured lines of today's `AGENTS.md`: "Respond to the player…" moves to the GM session instructions, and "This workspace exists only to run a tabletop session." becomes the generic "This workspace exists only to run this session." in the Codex preamble (see "Prompts").

## Left to the builder

- File names inside the new folders, and the exact names of port members, as long as the meaning above holds.
- The scripted runtime's API details.
- The order of commits and how the test migration is split.
