# Codex Runtime Notes

## Purpose

This document clarifies what `codex-dm` gets from the Codex SDK runtime and what it does not.

It exists to prevent future sessions from overstating prompt control in `codex_subscription` mode.

## Important Distinction

`codex_subscription` does not mean "a clean, neutral, general-purpose model wrapper."

It means:

- the app is using the Codex SDK
- the SDK is running the Codex agent
- the app overlays that agent with strong tabletop-specific instructions and tool constraints

## What Is True Today

The current GM runtime does all of the following:

- injects a GM contract that explicitly says the model is not acting as a coding assistant
- injects per-turn GM instructions, policy summary, prompt fragments, and the current context packet
- writes a runtime `AGENTS.md` file into the Codex workspace
- disables network access
- uses a read-only sandbox
- tells Codex to use the local MCP tools instead of shell/file exploration

Relevant files:

- `src/gm/instructions.ts`
- `src/gm/adapters/codex/codex-gm.ts`

This is enough to make the runtime behave much more like a GM than a coding assistant in practice.

## What Is Not Guaranteed

The current runtime does **not** prove that the underlying Codex agent has no residual coding bias.

OpenAI's Codex SDK is documented as embedding the same Codex agent used by Codex clients, and OpenAI has described that agent as including a tuned prompt, tool definitions, and agent loop for coding workflows.

So the safe claim is:

- `codex_subscription` = constrained Codex agent

Not:

- `codex_subscription` = fully clean non-coding base prompt

## Practical Conclusion

For `codex-dm` today:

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

- `developer_instructions` (the GM contract)
- `mcp_servers.codex_dm.command` and `mcp_servers.codex_dm.args` (the local MCP server)
- `model_reasoning_effort`, `approval_policy` and `sandbox_workspace_write.network_access`, set by the SDK from `ThreadOptions`

Checked against SDK and CLI 0.172.0 on 2026-11-25: `codex debug prompt-input` shows the developer instructions in the model input, and `codex mcp list` shows the `codex_dm` server built from the overrides.

When updating the SDK again:

- diff `node_modules/@openai/codex-sdk/dist/index.d.ts` and `index.js` against the previous version
- check the config keys above with `codex debug prompt-input -c ...` and `codex mcp list -c ...`
- run `npx codex debug models` to confirm the default model in `src/infra/config/env.ts` is still in the catalog
- `tests/gm/adapters/codex/codex-sdk.test.ts` fails type checking when the SDK adds or removes a reasoning effort level

## MCP Tool Registration

Every deterministic tool is defined once in `src/tools/`, with `defineTool`: its name, description, zod input and output schemas, and handler. The domain modules (`dice.ts`, `rules.ts`, `narrative.ts`, `cadence.ts`, and the others) are assembled into `toolTable` in `src/tools/tool-table.ts`. Handlers run against a `ToolContext` (`src/tools/context.ts`). `createSessionRuntime` in `src/composition/session-runtime.ts` builds the one `ToolContext`; `src/composition/persistent-tool-registry.ts` calls it for the MCP server process and `src/use-cases/live-session/session-setup.ts` for the live session.

`createToolRegistry(ctx)` binds the table to one context and keeps only the tools whose `isAvailable(ctx)` is true; `record_narrative_influence` needs a turn context. `startMcpServer` in `src/mcp/server.ts` (started as a process by `src/entrypoints/mcp-server.ts`) registers every tool of that registry in one loop, with `inputSchema: tool.input` and `outputSchema: tool.output`, and wraps each result with `buildReply`. No tool is registered by hand.

The SDK parses the arguments with the input schema before calling the tool, and `Tool.invoke` parses them again, so input transforms must be idempotent: trimming, and turning numeric ids into strings. `invoke` also validates the handler's result against the output schema, so in-process callers get the same value and the same errors as MCP callers.

`tests/mcp/server-stdio.test.ts` compares the full `tools/list` reply (name, description, input and output JSON Schema of every tool) with `tests/mcp/__snapshots__/tools-list.json`. That snapshot is the guard for what Codex sees: a change to it must be intended, and the diff shows exactly what changed. Update it with `npx vitest run tests/mcp/server-stdio.test.ts -u` and review the diff.

## MCP Tool Schemas

The MCP SDK converts every tool's zod input and output schema to JSON Schema when Codex calls `tools/list`. If one schema contains a type JSON Schema cannot express, such as `z.bigint()` or `z.date()`, the whole `tools/list` call fails and Codex gets none of the server's tools. This happened on `main` until SW-8: four id schemas in `src/mcp/server.ts` accepted `z.bigint()`. `tests/tools/tool-table.test.ts` converts every tool's schemas with `z.toJSONSchema` to catch this early.

`tests/mcp/server.test.ts` mocks the MCP SDK and the persistent registry, so it cannot catch this. `tests/mcp/server-stdio.test.ts` mocks nothing: a live session over a temporary data directory builds its GM runtime, the test launches the MCP server with the exact command that runtime gives Codex, and talks to it through the real MCP SDK client over stdio. It lists the tools, reads a character imported with `/character import`, resolves a hidden check, spends hit points, and reads the hidden check back through the live session's `/audit`. Keep it passing when adding or changing tools.

`tests/e2e/golden-session.test.ts` plays a short session through the same path. Only the model is scripted: `tests/support/scripted-codex.ts` replaces the Codex SDK client that `createCodexGmRuntime` takes as its third argument. Each scripted run launches the MCP server from the launch config the runtime passed to the client, calls the scripted tools over stdio and returns a fixed reply, so the live session, the turn context file, the MCP server process and SQLite all run as in production.

## Related Docs

- `docs/billing-and-auth.md`
- `docs/architecture/invariants.md`
- `docs/current-state.md`
