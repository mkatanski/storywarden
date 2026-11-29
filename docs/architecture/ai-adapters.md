# How to add an AI adapter

The GM and the campaign draft agent run on one provider-neutral port, `AgentRuntime` in `libs/core/src/ai/agent-runtime.port.ts`. It has two adapters: Codex (`libs/core/src/ai/adapters/codex/`) and Claude on the Messages API (`libs/core/src/ai/adapters/claude/`, section 8). This guide lists what an adapter has to provide. Nothing outside `libs/core/src/ai/` changes when you add one.

The dependency rules keep the boundary: core may import only shared (`docs/architecture/design.md`, section 1.4), so an adapter never sees the GM, campaigns or turns. Agents live with the use cases that use them (`libs/play/src/application/live-session/gm/`, `libs/play/src/application/studio/draft-agent.ts`) and send the adapter only instructions, inputs, tools and schemas.

## 1. Implement `AgentRuntime`

Create `libs/core/src/ai/adapters/<provider>/` with a class that extends the abstract class `AgentRuntime`, as `CodexRuntime` in `adapters/codex/codex-runtime.ts` and `ClaudeRuntime` in `adapters/claude/claude-runtime.ts` do. It extends rather than implements the port: the lint rule `@typescript-eslint/no-unsafe-class-instance-assignment` rejects any other value where an `AgentRuntime` is expected. It provides:

- `description`: `{ provider, model }`. The session shows the model (`LiveSession.model`).
- `openSession(spec)`: returns an `AgentSession` whose `run(input)` sends one input, lets the model call tools until it is done, and returns its final text as is, even when it is empty. The GM decides what an empty reply means.
- `generate(request)`: one structured generation without tools; see section 6.

`spec.instructions` are the stable session instructions (system or developer prompt). `spec.workDir` is the session's directory, and the adapter shares it: the GM session writes the turn context file at its root, and the MCP server process reads it (section 4). Keep the adapter's own files in a subdirectory of its own, as the Codex adapter does with `codex/`, write nothing elsewhere in `workDir`, and give the model no write access outside that subdirectory. A model that could write to `workDir` itself could edit the turn context file and move tool events to another turn. Provider-specific text goes into the adapter, never into the agents: the Codex adapter adds its own preamble (`preamble.ts`), because only a coding agent with a workspace and a shell needs to hear it.

## 2. Own the config schema and the env reader

Put the adapter's config next to it, as `adapters/codex/config.ts` and `adapters/claude/config.ts` do:

- a zod schema with `provider: z.literal('<provider>')` and a `model: string`, plus whatever the provider needs (auth, effort, ...);
- an env reader, `(<env>) => <Provider>AiConfig`, that keeps env names, defaults and error messages in one place;
- the `CODEX_DM_PROVIDER` values the adapter owns.

Then register them in `libs/core/src/ai/ai-config.ts`: add the env values to the provider enum and map each value to the reader in `ENV_READERS`. `loadAiConfig(env)` reads `CODEX_DM_PROVIDER` and hands the environment to the reader that owns the value.

## 3. Add the union member and the factory entry

- Add the adapter's config type to `AiConfig` and its schema to `aiConfigSchema` in `libs/core/src/ai/ai-config.ts`.
- Add an entry for the provider to `RUNTIME_FACTORIES` in `libs/core/src/ai/create-agent-runtime.ts`, which builds the adapter from its config. The map's type requires one entry per provider in `AiConfig`, so a missing entry does not compile.

`createAgentRuntime(config.ai)` is the only place that picks an adapter. `AiModule` (`libs/core/src/ai/ai.module.ts`) provides its result as the `AgentRuntime` of the application context, built from the `AppConfig` that `ConfigModule` reads from the environment. One context serves a process, so every session and studio in it runs on that one runtime: play's `OpenLiveSessionHandler` and `DraftCampaignHandler` inject it.

## 4. Choose a tool path

Each session gets its tools in two forms (`spec.toolAccess`):

- `tools`: the live session's registry tools, already bound to the session. Each has a name, a description, zod `input` and `output` schemas, and `invoke(rawInput)`, which validates the input, runs the tool and validates the result. Tool events written during a turn carry that turn's metadata. Use this path when the provider lets you run tools in your own process.
- `mcpStdio`: the launch (`command`, `args`, server name `codex_dm`) of a separate MCP server process that serves the same tools over stdio. Use it when the provider only accepts MCP servers. The GM session writes the turn context file before each run, so tool events in that process carry the turn's metadata too.

The Codex adapter uses `mcpStdio` and throws when it is missing, because Codex cannot call in-process tools. The Claude adapter uses `tools` and ignores `mcpStdio`.

`callAgentTool(tools, name, rawInput)` in `libs/core/src/ai/agent-tool-call.ts` runs one call the model asked for on the in-process path. It never throws: an unknown tool, input the tool's schema rejects and an error the tool throws come back as `{ ok: false, error }`, which the adapter hands to the model as an error tool result, so the model can correct itself and the run goes on. `toJsonSchema(schema, io)` in `libs/core/src/ai/json-schema.ts` turns a zod schema into plain JSON Schema: `io: 'input'` for a tool's arguments, `'output'` (the default) for a structured reply.

## 5. History

The port never passes conversation history. A stateful adapter may keep its own thread or session inside an `AgentSession`, as the Codex adapter keeps one Codex thread per session and the Claude adapter keeps its own message history (section 8). A stateless adapter can send each `run` on its own: every GM input already carries the recap and the last dialogue lines (`ContextPacket.recap` and `recentDialogue`), which is also how a session continues after a restart, when the adapter's history is gone.

## 6. Structured output

`generate` gets the zod schema in `request.output`. Convert it to the provider's schema format (the Codex adapter uses `z.toJSONSchema` without the `$schema` key, `toCodexOutputSchema`), send it with the request, then read the reply's text with `parseStructuredOutput(text, request.output)` from `libs/core/src/ai/structured-output.ts`, which runs `JSON.parse` and the schema. Prepend `request.instructions`, when given, in whatever way the provider expects.

A reply that is not the requested output rejects with `StructuredOutputError`, the port's one error for "the model replied, but there is no usable output". `parseStructuredOutput` throws it for a reply that is not JSON or does not match the schema. When the SDK parses the reply itself (and throws its own error for a bad reply) or reports a refusal or a cut-off reply (a `max_tokens` stop), map that to `StructuredOutputError` too, with the SDK's error as `cause` and the reply text as `reply` when there is one. Size the request's output limit so a cut-off is rare: where thinking counts towards the limit, as on `claude-opus-5-5`, where it cannot be switched off, a tight limit turns every reply into "no output". Name the limit in the cut-off's message, so a limit that is too small shows. Every other rejection (transport, a malformed stream event, auth, API errors) stays the runtime's own failure and must not be a `StructuredOutputError`. Callers key on the class alone: the campaign studio reads `StructuredOutputError` as "no draft" and promotes nothing, and passes any other error to the owner (`libs/play/src/application/studio/draft-agent.ts`).

## 7. Testing

- Unit-test the adapter with a fake provider client, as `libs/core/src/ai/adapters/codex/codex-runtime.spec.ts` does through the `CreateCodexClient` seam and `libs/core/src/ai/adapters/claude/claude-runtime.spec.ts` through `CreateClaudeClient`: the client config, the instructions the model receives, thread or session reuse, that it writes nothing in `workDir` outside its own subdirectory, the empty reply passed through, and `generate` with a valid reply and with a reply that is not JSON and one that fails the schema, each rejecting with `StructuredOutputError` (`rejects.toBeInstanceOf`), plus any SDK refusal, cut-off or parse error the adapter maps, and a transport or API error that does not.
- If the SDK lets you replace its network layer, check the real client offline too: `libs/core/src/ai/adapters/claude/claude-client.spec.ts` passes the Anthropic SDK a fake `fetch` and checks the request on the wire and the streamed reply.
- Test the config reader like `libs/core/src/ai/adapters/claude/config.spec.ts`, and its registration in `libs/core/src/config/env.spec.ts`, `create-agent-runtime.spec.ts` and `ai.module.spec.ts`.
- Use-case tests do not need the adapter: they run on `libs/core/src/testing/scripted-agent-runtime.ts`, which they pass as `agentRuntime`; `AiModule` then provides it instead of the configured adapter. Its `generate` reads each scripted output through `parseStructuredOutput` too; `rawReply(text)` scripts a reply that is not JSON.
- If the adapter uses `mcpStdio`, an end-to-end test like `apps/mcp-server-e2e/src/golden-session.spec.ts` can drive it through the real MCP process with a scripted client.

## 8. The Claude adapter

`ClaudeRuntime` (`libs/core/src/ai/adapters/claude/`) runs agents on the Claude Messages API through `@anthropic-ai/sdk`, with an Anthropic API key. `CODEX_DM_PROVIDER=anthropic_api` selects it; `claudeConfigFromEnv` reads `ANTHROPIC_API_KEY` (required), `ANTHROPIC_MODEL` (default `claude-opus-5-5`) and `ANTHROPIC_EFFORT` (default `medium`). No live API call has been made with it yet; its specs run on a fake client and a fake `fetch`.

- **Requests.** One seam, `ClaudeClient.createMessage`, sends a request and resolves to the whole reply. The real client streams every request (`client.beta.messages.stream(...).finalMessage()`): GM requests carry the session's history and leave room for thinking, and a long request that does not stream risks the HTTP timeout. `max_tokens` is 64,000, because thinking counts towards it. Thinking is adaptive, and `output_config.effort` comes from the config and is always sent: on `claude-opus-5-5` thinking cannot be switched off, so effort is the only control over depth, latency and cost. The adapter never forces `tool_choice`, which recent models reject.
- **Effort.** `medium` is the default because mechanics run in deterministic tools, so a GM turn needs reliable tool calls and good prose more than deep reasoning, and the player waits for every turn. It is Anthropic's recommended starting level for `claude-opus-5-5`, which is also that model's API default; the adapter sends it explicitly, so another model runs at the same level instead of its own default.
- **Tools.** A session sends the in-process `tools` as custom tools (their input schema from `toJsonSchema(tool.input, 'input')`). When a reply stops with `tool_use`, the adapter runs every requested call through `callAgentTool`, one after another in the order asked, since tools change shared state, and sends all results back in one user message; a failed call becomes a `tool_result` with `is_error: true`. A run gives up after 50 requests, so a model that never stops calling tools cannot run up the bill without end.
- **History.** Each `AgentSession` keeps its own message history for its whole life, append-only: every request sends the history so far, every reply goes back unchanged, thinking blocks included, and nothing earlier is ever edited, because recent models check that the conversation behind each thinking block is unchanged ("preserved thinking"). A run appends only replies it continues from, and never a reply without content, since the API rejects an empty assistant message. A run the model never answered (a refusal, a reply cut off at `max_tokens`, a failed request, an empty reply) takes its input back out, so later requests do not send it again and a retry does not repeat it; removing the end of the history changes no earlier thinking block's conversation. Tool rounds that ran stay even when the run then fails: the tools changed the game, and the next run's input follows them, so the model sees what happened. After a restart the history is gone, and the context packet carries the recap and recent dialogue (section 5).
- **Long sessions.** Server-side compaction at a token threshold (beta `compact-2026-01-12`, a `compact_20260112` edit in `context_management`) keeps a session inside the context window: when a request's input reaches 150,000 tokens, the API summarizes the conversation into a `compaction` block at the start of the reply and ignores everything before that block on later requests. The adapter only keeps appending replies as they came, so the history stays append-only and nothing is trimmed on the client. The edit carries its own summarization instructions, which tell the model not to call tools while it summarizes: the API docs warn that with tools defined the model otherwise sometimes calls one, and the compaction fails. On `claude-opus-5-5` custom instructions summarize the visible conversation only, without earlier thinking blocks; the durable game state lives in the database and reaches every turn through the context packet, so the summary needs only the conversation. On-demand compaction (beta `compact-2026-09-04`) would let the adapter choose when to compact and avoid the slower turn that compacts, but it needs a token count and a history swap on the client; threshold compaction needs neither.
- **Caching.** The tools and the system prompt never change during a session, so they form a stable prefix. An explicit `cache_control` breakpoint on the system prompt caches the tools and the system prompt together, and survives compaction; the top-level `cache_control` moves a second breakpoint to the end of each request's history, so a request reads the previous one's prefix from the cache.
- **Structured output.** `generate` sends the schema as `output_config.format` (`json_schema`). Structured outputs accept only part of JSON Schema, so the SDK's `transformJSONSchema` moves the constraints the API does not take (such as `minLength`) into descriptions; the adapter then reads the reply text with `parseStructuredOutput` and the full zod schema (section 6). A refusal and a reply cut off at the 64,000-token limit (or at the end of the context window) reject with `StructuredOutputError` too, the cut-off with the limit in its message; the limit is that high because thinking counts towards it.
- **Stops and errors.** The adapter checks `stop_reason` before it reads any content. `end_turn` is an answer; `tool_use` runs the tools; `refusal` (with its `stop_details.category`), `max_tokens`, `model_context_window_exceeded` and anything else reject with a message that says so. In `generate` the first three are `StructuredOutputError`s, and an unexpected stop is the runtime's own failure. An error of the SDK (`APIError` and its subclasses) rejects with a message that says what went wrong and which setting to check (`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`), with the SDK's error as its `cause` (`api-errors.ts`); the SDK has already retried connection errors, 408, 409, 429 and 5xx twice by then.
- **Not used.** The adapter writes no files and uses neither `workDir` nor `mcpStdio`. It does not send the server-side refusal fallback (`fallbacks`), which reruns a declined request on another model: that is a beta that only some models accept, and it needs live checking.

## 9. Mapping notes (untested pointers)

These are starting points, not verified designs. Check the provider's current documentation before relying on them.

- **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`, a separate product from the Messages API SDK). Pass `mcpStdio` as a stdio MCP server in its options. Like Codex, it is a coding agent with built-in file and shell tools, so its adapter would need its own preamble and tool restrictions.
