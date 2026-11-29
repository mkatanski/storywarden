# Codex Runtime Notes

This is a historical record: it describes the Codex runtime that SW-123 removed in November 2026, with the paths and names of its time.

## Purpose

This document clarifies what Storywarden gets from the Codex SDK runtime and what it does not.

It exists to prevent future sessions from overstating prompt control in `codex_subscription` mode.

## Important Distinction

`codex_subscription` does not mean "a clean, neutral, general-purpose model wrapper."

It means:

- the app is using the Codex SDK
- the SDK is running the Codex agent
- the app overlays that agent with strong tabletop-specific instructions and tool constraints

## What Is True Today

The GM runs on the provider-neutral `AgentRuntime` port (`libs/core/src/ai/agent-runtime.port.ts`). This document covers its Codex adapter, used with `codex_subscription`; with `openai_api` the GM runs on the OpenAI adapter and with `anthropic_api` on the Claude adapter, which call their APIs directly and involve no Codex (`docs/architecture/ai-adapters.md`). The Codex adapter and the GM agent together do all of the following:

- put the Codex preamble before the GM's instructions: the model is not acting as a coding assistant, must not inspect files, run shell commands or modify the workspace, should prefer the MCP tools over any local command, and the workspace exists only to run this session
- inject the GM session instructions (the GM contract and "Respond to the player in immersive plain text.") once per session, and per-turn GM instructions, policy summary, prompt fragments, and the current context packet in each input
- write a runtime `AGENTS.md` file into the Codex workspace, with the same text as `developer_instructions`; the workspace is the `codex/` subdirectory of the session's work directory, not the work directory itself, which also holds the GM session's turn context file
- disable network access
- use a read-only sandbox

Relevant files:

- `libs/core/src/ai/adapters/codex/preamble.ts` (the Codex preamble, the only Codex-specific instruction text)
- `libs/core/src/ai/adapters/codex/codex-runtime.ts` (thread setup, `developer_instructions`, `AGENTS.md`, the MCP server config, structured `generate`)
- `libs/play/src/application/live-session/gm/instructions.ts` and `libs/play/src/application/live-session/gm/gm-input.ts` (the provider-neutral GM contract and inputs)
- `libs/play/src/application/live-session/gm/gm-session.ts` (the GM session: writes the turn context file, fails on an empty reply)

This is enough to make the runtime behave much more like a GM than a coding assistant in practice.

## What Is Not Guaranteed

The current runtime does **not** prove that the underlying Codex agent has no residual coding bias.

OpenAI's Codex SDK is documented as embedding the same Codex agent used by Codex clients, and OpenAI has described that agent as including a tuned prompt, tool definitions, and agent loop for coding workflows.

So the safe claim is:

- `codex_subscription` = constrained Codex agent

Not:

- `codex_subscription` = fully clean non-coding base prompt

## Practical Conclusion

For Storywarden today:

- Codex can be strongly steered into GM behavior
- Codex can be prevented from acting like a normal repo-editing assistant during play
- Codex should still be treated as a coding-oriented agent runtime under the hood

If a future milestone requires a truly clean storyteller runtime with minimal coding-agent bias, that should be implemented as a separate provider path rather than assumed from the existing Codex SDK path.

## Recommended Language

When describing the current system, prefer:

- "subscription-backed Codex runtime with GM-specific constraints"

Avoid saying:

- "clean raw model"
- "fully replaced system prompt"
- "no coding prompt remains"

## SDK And CLI Version

`@openai/codex-sdk` bundles a Codex CLI of the same version (`@openai/codex`). The SDK runs `codex exec` and turns `ThreadOptions` into CLI flags and `--config` overrides. Updating the SDK therefore also updates the agent runtime.

The GM runtime depends on these Codex config keys:

- `developer_instructions` (the Codex preamble, then the GM session instructions)
- `mcp_servers.codex_dm.command` and `mcp_servers.codex_dm.args` (the local MCP server, from `buildMcpServerLaunch` in `libs/play/src/application/tool-server/launch.ts`): the current Node binary runs the built server, `apps/mcp-server/dist/main.js`, whose path the TUI passes in (`AppPaths.mcpServerEntry`), followed by the session's arguments
- `model_reasoning_effort`, `approval_policy` and `sandbox_workspace_write.network_access`, set by the SDK from `ThreadOptions`

Checked against SDK and CLI 0.172.0 on 2026-11-25: `codex debug prompt-input` shows the developer instructions in the model input, and `codex mcp list` shows the `codex_dm` server built from the overrides.

When updating the SDK again:

- diff `node_modules/@openai/codex-sdk/dist/index.d.ts` and `index.js` against the previous version
- check the config keys above with `codex debug prompt-input -c ...` and `codex mcp list -c ...`
- run `npx codex debug models` to confirm the default model in `libs/core/src/ai/adapters/codex/config.ts` is still in the catalog
- `libs/core/src/ai/adapters/codex/codex-client.spec.ts` fails type checking when the SDK adds or removes a reasoning effort level

## MCP Tool Registration

Every deterministic tool is defined once, as a method with `@Tool` (its name, description, and zod input and output schemas) on the tool class of its area, in the `src/presenters/mcp/` folder of the library that owns the area: `DiceTools` in `libs/checks/src/presenters/mcp/dice.tools.ts`, `EffectTools` in `libs/characters/src/presenters/mcp/effect.tools.ts`, and the others. The decorator, the registry and the tool contract are in `libs/core/src/mcp/`. Each class is a provider of its library's Nest module and injects the command and query buses its tools dispatch through (`DiceTools`, whose tools keep no state, injects nothing); each tool method takes the session of its call. `TOOL_PROVIDERS` in `libs/play/src/application/tool-server/tool-providers.ts` lists the classes in registration order, and `ToolRegistries` in `tool-registries.ts` builds the registry over the instances the application context resolves. `libs/play/src/application/commands/open-live-session.handler.ts` takes the registry for the live session, bound to its session, and `SessionTools` in `apps/mcp-server/src/session-tools.ts` takes it for the MCP server process, bound to the session its arguments name.

`createToolRegistry(providers)` binds each tool-class instance's `@Tool` methods to that instance, in declaration order, and keeps only the tools that are available; `record_narrative_influence` needs a turn context. The MCP server process (`apps/mcp-server/src/main.ts`, bundled to `apps/mcp-server/dist/main.js`) runs on a Nest application context of `McpServerModule.forSession(args)`, created by `startMcpServer` in `apps/mcp-server/src/server.ts`. Its `StdioServer` (`apps/mcp-server/src/stdio-server.ts`) is a thin wrapper over the MCP SDK, not `@nestjs/mcp` (`docs/architecture/design.md`, section 6): it registers every tool of the session's registry in one loop, in registry order, with `inputSchema: tool.input` and `outputSchema: tool.output`, wraps each result with `buildReply`, and connects the stdio transport. No tool is registered by hand. Nest logs only to stderr (`StderrLogger`), because stdout carries the protocol. The process closes its application context, and the database connection with it, when Codex closes stdin, on SIGTERM, on SIGHUP and on SIGINT.

The SDK parses the arguments with the input schema before calling the tool, and each tool's `invoke` (`invokeTool` in `libs/core/src/mcp/tool-contract.ts`) parses them again, so input transforms must be idempotent: trimming, and turning numeric ids into strings. `invoke` also validates the method's result against the output schema, so in-process callers get the same value and the same errors as MCP callers.

`apps/mcp-server-e2e/src/mcp-stdio.spec.ts` compares the full `tools/list` reply (name, description, input and output JSON Schema of every tool) with `apps/mcp-server-e2e/src/__snapshots__/tools-list.json`. That snapshot is the guard for what Codex sees: a change to it must be intended, and the diff shows exactly what changed. It sorts the tools by name, so it does not pin their order; `libs/play/src/application/tool-server/tool-providers.spec.ts` pins the registration order, with and without a turn context. Update it with `npx nx e2e @storywarden/mcp-server-e2e -- src/mcp-stdio.spec.ts -u` and review the diff.

## MCP Tool Schemas

The MCP SDK converts every tool's zod input and output schema to JSON Schema when Codex calls `tools/list`. If one schema contains a type JSON Schema cannot express, such as `z.bigint()` or `z.date()`, the whole `tools/list` call fails and Codex gets none of the server's tools. This happened once on `main`: four id schemas of the MCP server accepted `z.bigint()`. `libs/play/src/application/tool-server/tool-providers.spec.ts` converts every tool's schemas with `z.toJSONSchema` to catch this early.

`apps/mcp-server/src/server.spec.ts` mocks the MCP SDK, so it cannot catch this. `apps/mcp-server-e2e/src/mcp-stdio.spec.ts` mocks nothing: a live session over a temporary data directory opens its GM session on the Codex adapter, the test launches the MCP server with the exact command that adapter gives Codex (the built bundle, which `npm test` builds first), and talks to it through the real MCP SDK client over stdio. It lists the tools, reads a character imported with `/character import`, resolves a hidden check, spends hit points, and reads the hidden check back through the live session's `/audit`. Keep it passing when adding or changing tools.

`apps/mcp-server-e2e/src/golden-session.spec.ts` plays a short session through the same path. Only the model is scripted: `apps/mcp-server-e2e/src/support/scripted-codex.ts` replaces the Codex SDK client that the `CodexRuntime` adapter takes as its second constructor argument. Each scripted run launches the MCP server from the launch config the adapter passed to the client, calls the scripted tools over stdio and returns a fixed reply, so the live session, the turn context file, the MCP server process and SQLite all run as in production.

`libs/play/src/application/live-session/lifecycle-and-turns.spec.ts` runs one turn on the Codex adapter with a stand-in client whose thread replies with nothing, and checks that the turn fails and is marked failed. Every other use-case test replaces the whole runtime with `libs/core/src/testing/scripted-agent-runtime.ts`, which calls the tools in process and never touches the Codex adapter or the MCP process.

## Related Docs

- `docs/billing-and-auth.md`
- `docs/architecture/invariants.md`
- `docs/current-state.md`
