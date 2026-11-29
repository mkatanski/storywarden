# How to add an AI adapter

The GM and the campaign draft agent run on one provider-neutral port, `AgentRuntime` in `libs/core/src/ai/agent-runtime.port.ts`. Two adapters implement it today: Codex (`libs/core/src/ai/adapters/codex/`, `CODEX_DM_PROVIDER=codex_subscription`) and the OpenAI API (`libs/core/src/ai/adapters/openai/`, `CODEX_DM_PROVIDER=openai_api`). This guide lists what another adapter, for example one for Claude, has to provide, and how the two existing ones do it. Nothing outside `libs/core/src/ai/` changes when you add one.

The dependency rules keep the boundary: core may import only shared (`docs/architecture/design.md`, section 1.4), so an adapter never sees the GM, campaigns or turns. Agents live with the use cases that use them (`libs/play/src/application/live-session/gm/`, `libs/play/src/application/studio/draft-agent.ts`) and send the adapter only instructions, inputs, tools and schemas.

## 1. Implement `AgentRuntime`

Create `libs/core/src/ai/adapters/<provider>/` with a class that extends the abstract class `AgentRuntime`, as `CodexRuntime` in `adapters/codex/codex-runtime.ts` and `OpenAiRuntime` in `adapters/openai/openai-runtime.ts` do. It extends rather than implements the port: the lint rule `@typescript-eslint/no-unsafe-class-instance-assignment` rejects any other value where an `AgentRuntime` is expected. It provides:

- `description`: `{ provider, model }`. The session shows the model (`LiveSession.model`).
- `openSession(spec)`: returns an `AgentSession` whose `run(input)` sends one input, lets the model call tools until it is done, and returns its final text as is, even when it is empty. The GM decides what an empty reply means.
- `generate(request)`: one structured generation without tools; see section 6.

`spec.instructions` are the stable session instructions (system or developer prompt). `spec.workDir` is the session's directory, and the adapter shares it: the GM session writes the turn context file at its root, and the MCP server process reads it (section 4). Keep the adapter's own files in a subdirectory of its own, as the Codex adapter does with `codex/`, write nothing elsewhere in `workDir`, and give the model no write access outside that subdirectory. The OpenAI adapter needs no files and writes nothing there. A model that could write to `workDir` itself could edit the turn context file and move tool events to another turn. Provider-specific text goes into the adapter, never into the agents: the Codex adapter adds its own preamble (`preamble.ts`), because only a coding agent with a workspace and a shell needs to hear it.

## 2. Own the config schema and the env reader

Put the adapter's config next to it, as `adapters/codex/config.ts` and `adapters/openai/config.ts` do:

- a zod schema with `provider: z.literal('<provider>')` and a `model: string`, plus whatever the provider needs (auth, effort, ...);
- an env reader, `(<env>) => <Provider>AiConfig`, that keeps env names, defaults and error messages in one place;
- the `CODEX_DM_PROVIDER` values the adapter owns.

Then register them in `libs/core/src/ai/ai-config.ts`: add the env values to the provider enum and map each value to the reader in `ENV_READERS`. `loadAiConfig(env)` reads `CODEX_DM_PROVIDER` and hands the environment to the reader that owns the value.

A provider SDK may read variables of its own from `process.env`, past the env object the app hands to `loadConfig`. Configure its client from the adapter's config instead. The OpenAI adapter's client (`adapters/openai/openai-client.ts`) passes the API key, sets the base URL, organization and project to `null`, so the SDK keeps the API's defaults instead of reading `OPENAI_BASE_URL`, `OPENAI_ORG_ID` and `OPENAI_PROJECT_ID`, and turns the SDK's logging off, which would otherwise write through `console` into the TUI's terminal and read `OPENAI_LOG`. The SDK still reads `OPENAI_CUSTOM_HEADERS`, which it offers no option to skip; Storywarden never sets it.

## 3. Add the union member and the factory entry

- Add the adapter's config type to `AiConfig` and its schema to `aiConfigSchema` in `libs/core/src/ai/ai-config.ts`.
- Add an entry for the provider to `RUNTIME_FACTORIES` in `libs/core/src/ai/create-agent-runtime.ts`, which builds the adapter from its config. The map's type requires one entry per provider in `AiConfig`, so a missing entry does not compile.

`createAgentRuntime(config.ai)` is the only place that picks an adapter. `AiModule` (`libs/core/src/ai/ai.module.ts`) provides its result as the `AgentRuntime` of the application context, built from the `AppConfig` that `ConfigModule` reads from the environment. One context serves a process, so every session and studio in it runs on that one runtime: play's `OpenLiveSessionHandler` and `DraftCampaignHandler` inject it.

## 4. Choose a tool path

Each session gets its tools in two forms (`spec.toolAccess`):

- `tools`: the live session's registry tools, already bound to the session. Each has a name, a description, zod `input` and `output` schemas, and `invoke(rawInput)`, which validates the input, runs the tool and validates the result. Tool events written during a turn carry that turn's metadata. Use this path when the provider lets you run tools in your own process.
- `mcpStdio`: the launch (`command`, `args`, server name `codex_dm`) of a separate MCP server process that serves the same tools over stdio. Use it when the provider only accepts MCP servers. The GM session writes the turn context file before each run, so tool events in that process carry the turn's metadata too.

The Codex adapter uses `mcpStdio` and throws when it is missing, because Codex cannot call in-process tools.

The OpenAI adapter uses `tools` and ignores `mcpStdio`. It sends each tool as a function tool with the JSON Schema of its zod input (`toJsonSchema(tool.input, 'input')` from `libs/core/src/ai/json-schema.ts`, so a field with a default may be left out) and runs every call the model makes through `callAgentTool` (`libs/core/src/ai/agent-tool-call.ts`), one at a time in the order the model made them. `callAgentTool` never throws: an unknown tool, input the tool rejects and an error the tool throws come back as a failed result, which the adapter sends back as `{"error": "<message>"}`, so the model can correct the call instead of the run failing. Arguments that are not valid JSON get the same treatment. A run that is still calling tools after 50 rounds stops with an error.

Strict mode is chosen per tool. It makes the model's arguments match the schema exactly, but takes only a subset of JSON Schema: closed objects, every property required, no `oneOf`, no open records. The adapter passes each schema through the SDK's `toStrictJsonSchema`, which rewrites it into that subset or throws when it cannot without changing what the schema accepts. The usual reason is a field that is optional but not nullable: strict mode would have the model send `null` for it, and the zod schema rejects `null`. A tool whose schema converts goes out with `strict: true`; any other tool goes out unchanged with `strict: false`, and `invoke` still validates its input.

## 5. History

The port never passes conversation history. A stateful adapter may keep its own thread or session inside an `AgentSession`, as the Codex adapter keeps one Codex thread per session. A stateless adapter can send each `run` on its own: every GM input already carries the recap and the last dialogue lines (`ContextPacket.recap` and `recentDialogue`). After a restart, those are also what carries the story into the new session.

The OpenAI adapter keeps the whole history of a session on our side (`adapters/openai/session-history.ts`), for the session's life:

- Every request goes out with `store: false`, so OpenAI stores nothing between requests, and carries the whole history as its `input`: each player input, and every item the model returned, in order, normalized by the SDK's `toResponseInputItems`.
- Reasoning items are replayed with their encrypted content (`include: ['reasoning.encrypted_content']`), which is how a stateless request gives a reasoning model its earlier reasoning, between tool calls and across turns.
- The instructions and the tools go out as request parameters on every request, not as history items, so they stay the same, which keeps the request's start cacheable.
- Long sessions stay inside the context window through the API's own compaction. Every session request sets `context_management: [{ type: 'compaction', compact_threshold: 200000 }]`. When the rendered context passes 200k tokens, the API compacts it while it answers and returns an encrypted compaction item that stands for everything before it; the history then keeps only that item and what follows it, as the API's compaction guide allows. 200k keeps every request below the 272k input tokens above which gpt-6.2-sol bills at the long-context rate, with room left for the instructions, the tools, the turn and its output. `COMPACT_THRESHOLD_TOKENS` in `adapters/openai/openai-session.ts` holds the number.
- A failed run keeps what it already added: the input, and any tool calls with their results, because their effects are already in the database.

## 6. Structured output

`generate` gets the zod schema in `request.output`. Convert it to the provider's schema format (`toJsonSchema` in `libs/core/src/ai/json-schema.ts` gives zod's JSON Schema without the `$schema` key; the Codex adapter's `toCodexOutputSchema` does the same), send it with the request, then read the reply's text with `parseStructuredOutput(text, request.output)` from `libs/core/src/ai/structured-output.ts`, which runs `JSON.parse` and the schema. Prepend `request.instructions`, when given, in whatever way the provider expects.

A reply that is not the requested output rejects with `StructuredOutputError`, the port's one error for "the model replied, but there is no usable output". `parseStructuredOutput` throws it for a reply that is not JSON or does not match the schema. When the SDK parses the reply itself or reports a refusal or a cut-off reply (a `max_tokens` stop), map that to `StructuredOutputError` too, with the SDK's error as `cause` and the reply text as `reply` when there is one. Every other rejection (transport, a malformed stream event, auth, API errors) stays the runtime's own failure and must not be a `StructuredOutputError`. Callers key on the class alone: the campaign studio reads `StructuredOutputError` as "no draft" and promotes nothing, and passes any other error to the owner (`libs/play/src/application/studio/draft-agent.ts`).

The OpenAI adapter asks for structured outputs (`text.format` of type `json_schema`) with the schema's output side, `strict: true` when the SDK's `toStrictJsonSchema` can convert it and `strict: false` otherwise, as for tools, and reads the reply with `parseStructuredOutput`. On the `StructuredOutputError` side it also puts a refusal, a stop by OpenAI's content filter (`incomplete_details.reason: 'content_filter'`) and a reply cut off at the output limit (`max_output_tokens`), with the refusal or the partial text as `reply`. Every request allows 64,000 output tokens, reasoning included (`MAX_OUTPUT_TOKENS` in `adapters/openai/openai-response.ts`): far more than a GM turn or a draft needs at `medium` effort, so a cut-off is rare, and the error names the limit. A failed response (`status: 'failed'`), an API error and a transport error are the runtime's own failures, with messages that name what to change; an API error keeps the SDK's error as its `cause`. A session's runs reject with plain errors for all of these, refusals and cut-offs included.

## 7. Testing

- Unit-test the adapter with a fake provider client, as `libs/core/src/ai/adapters/codex/codex-runtime.spec.ts` does through the `CreateCodexClient` seam, and the OpenAI adapter's specs do through `CreateOpenAiClient` with the fake in `libs/core/src/testing/fake-openai-client.ts`: the client config, the instructions the model receives, thread or session reuse, that it writes nothing in `workDir` outside its own subdirectory, the empty reply passed through, and `generate` with a valid reply and with a reply that is not JSON and one that fails the schema, each rejecting with `StructuredOutputError` (`rejects.toBeInstanceOf`), plus any SDK refusal or parse error the adapter maps.
- Test the config reader like `libs/core/src/ai/adapters/openai/config.spec.ts`, and how `loadConfig` hands each `CODEX_DM_PROVIDER` value to it in `libs/core/src/config/env.spec.ts`.
- Use-case tests do not need the adapter: they run on `libs/core/src/testing/scripted-agent-runtime.ts`, which they pass as `agentRuntime`; `AiModule` then provides it instead of the configured adapter. Its `generate` reads each scripted output through `parseStructuredOutput` too; `rawReply(text)` scripts a reply that is not JSON.
- If the adapter uses `mcpStdio`, an end-to-end test like `apps/mcp-server-e2e/src/golden-session.spec.ts` can drive it through the real MCP process with a scripted client.

## 8. Mapping notes (untested pointers)

These are starting points, not verified designs. Check the provider's current documentation before relying on them.

- **Claude Messages API.** The in-process `tools` fit the TypeScript SDK's Tool Runner: wrap each tool with `betaZodTool` (from `@anthropic-ai/sdk/helpers/beta/zod`) using its zod input schema and `invoke`, and run the loop with `client.beta.messages.toolRunner(...)`. The runner is stateless across calls, which fits section 5. Structured output for `generate` goes through `output_config.format` with a JSON schema (or `client.messages.parse()`).
- **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`, a separate product from the Messages API SDK). Pass `mcpStdio` as a stdio MCP server in its options. Like Codex, it is a coding agent with built-in file and shell tools, so its adapter would need its own preamble and tool restrictions.
