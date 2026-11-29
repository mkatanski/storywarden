# How to add an AI adapter

The GM and the campaign draft agent run on one provider-neutral port, `AgentRuntime` in `libs/core/src/ai/agent-runtime.port.ts`. Codex is the only adapter today (`libs/core/src/ai/adapters/codex/`). This guide lists what a second adapter, for example one for Claude, has to provide. Nothing outside `libs/core/src/ai/` changes when you add one.

The dependency rules keep the boundary: core may import only shared (`docs/architecture/design.md`, section 1.4), so an adapter never sees the GM, campaigns or turns. Agents live with the use cases that use them (`libs/play/src/application/live-session/gm/`, `libs/play/src/application/studio/draft-agent.ts`) and send the adapter only instructions, inputs, tools and schemas.

## 1. Implement `AgentRuntime`

Create `libs/core/src/ai/adapters/<provider>/` with a class that extends the abstract class `AgentRuntime`, as `CodexRuntime` in `adapters/codex/codex-runtime.ts` does. It extends rather than implements the port: the lint rule `@typescript-eslint/no-unsafe-class-instance-assignment` rejects any other value where an `AgentRuntime` is expected. It provides:

- `description`: `{ provider, model }`. The session shows the model (`LiveSession.model`).
- `openSession(spec)`: returns an `AgentSession` whose `run(input)` sends one input, lets the model call tools until it is done, and returns its final text as is, even when it is empty. The GM decides what an empty reply means.
- `generate(request)`: one structured generation without tools; see section 6.

`spec.instructions` are the stable session instructions (system or developer prompt). `spec.workDir` is the session's directory, and the adapter shares it: the GM session writes the turn context file at its root, and the MCP server process reads it (section 4). Keep the adapter's own files in a subdirectory of its own, as the Codex adapter does with `codex/`, write nothing elsewhere in `workDir`, and give the model no write access outside that subdirectory. A model that could write to `workDir` itself could edit the turn context file and move tool events to another turn. Provider-specific text goes into the adapter, never into the agents: the Codex adapter adds its own preamble (`preamble.ts`), because only a coding agent with a workspace and a shell needs to hear it.

## 2. Own the config schema and the env reader

Put the adapter's config next to it, as `adapters/codex/config.ts` does:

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

The Codex adapter uses `mcpStdio` and throws when it is missing, because Codex cannot call in-process tools.

## 5. History

The port never passes conversation history. A stateful adapter may keep its own thread or session inside an `AgentSession`, as the Codex adapter keeps one Codex thread per session. A stateless adapter can send each `run` on its own: every GM input already carries the recap and the last dialogue lines (`ContextPacket.recap` and `recentDialogue`).

## 6. Structured output

`generate` gets the zod schema in `request.output`. Convert it to the provider's schema format (the Codex adapter uses `z.toJSONSchema` without the `$schema` key, `toCodexOutputSchema`), send it with the request, then read the reply's text with `parseStructuredOutput(text, request.output)` from `libs/core/src/ai/structured-output.ts`, which runs `JSON.parse` and the schema. Prepend `request.instructions`, when given, in whatever way the provider expects.

A reply that is not the requested output rejects with `StructuredOutputError`, the port's one error for "the model replied, but there is no usable output". `parseStructuredOutput` throws it for a reply that is not JSON or does not match the schema. When the SDK parses the reply itself or reports a refusal or a cut-off reply (a `max_tokens` stop), map that to `StructuredOutputError` too, with the SDK's error as `cause` and the reply text as `reply` when there is one. Every other rejection (transport, a malformed stream event, auth, API errors) stays the runtime's own failure and must not be a `StructuredOutputError`. Callers key on the class alone: the campaign studio reads `StructuredOutputError` as "no draft" and promotes nothing, and passes any other error to the owner (`libs/play/src/application/studio/draft-agent.ts`).

## 7. Testing

- Unit-test the adapter with a fake provider client, as `libs/core/src/ai/adapters/codex/codex-runtime.spec.ts` does through the `CreateCodexClient` seam: the client config, the instructions the model receives, thread or session reuse, that it writes nothing in `workDir` outside its own subdirectory, the empty reply passed through, and `generate` with a valid reply and with a reply that is not JSON and one that fails the schema, each rejecting with `StructuredOutputError` (`rejects.toBeInstanceOf`), plus any SDK refusal or parse error the adapter maps.
- Test the config reader like `libs/core/src/config/env.spec.ts`.
- Use-case tests do not need the adapter: they run on `libs/core/src/testing/scripted-agent-runtime.ts`, which they pass as `agentRuntime`; `AiModule` then provides it instead of the configured adapter. Its `generate` reads each scripted output through `parseStructuredOutput` too; `rawReply(text)` scripts a reply that is not JSON.
- If the adapter uses `mcpStdio`, an end-to-end test like `apps/mcp-server-e2e/src/golden-session.spec.ts` can drive it through the real MCP process with a scripted client.

## 8. Mapping notes (untested pointers)

These are starting points, not verified designs. Check the provider's current documentation before relying on them.

- **Claude Messages API.** The in-process `tools` fit the TypeScript SDK's Tool Runner: wrap each tool with `betaZodTool` (from `@anthropic-ai/sdk/helpers/beta/zod`) using its zod input schema and `invoke`, and run the loop with `client.beta.messages.toolRunner(...)`. The runner is stateless across calls, which fits section 5. Structured output for `generate` goes through `output_config.format` with a JSON schema (or `client.messages.parse()`).
- **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`, a separate product from the Messages API SDK). Pass `mcpStdio` as a stdio MCP server in its options. Like Codex, it is a coding agent with built-in file and shell tools, so its adapter would need its own preamble and tool restrictions.
