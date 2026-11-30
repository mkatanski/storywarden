# Billing And Auth

## Purpose

This document defines how Storywarden uses OpenAI and Anthropic authentication and billing modes.

The goal is to support interchangeable runtime modes without mixing them:

- `anthropic_api`
- `openai_api`

The app always runs in exactly one mode at a time, and the player chooses it: `STORYWARDEN_PROVIDER` has no default.

## Choosing A Mode

Set `STORYWARDEN_PROVIDER` to one of the modes below, and the API key that mode needs. Without it, the TUI stops at startup with a message that names the variable, its values and the key each needs:

```
STORYWARDEN_PROVIDER is not set. Set it to the AI provider the GM runs on: anthropic_api (needs ANTHROPIC_API_KEY) or openai_api (needs OPENAI_API_KEY).
```

The MCP server process starts without a provider: it runs no GM.

Earlier versions also ran the GM through Codex on a ChatGPT login (`codex_subscription`, the old default). That mode was removed; `STORYWARDEN_PROVIDER=codex_subscription` now stops the app with the list of values it takes.

## Current Runtime Modes

### `anthropic_api`

Use this mode when you want the GM and the campaign studio to run on Claude, billed to your own Anthropic API account.

Operationally:

- set `STORYWARDEN_PROVIDER=anthropic_api`
- set `ANTHROPIC_API_KEY`
- optionally set `ANTHROPIC_MODEL` (default `claude-opus-5-5`) and `ANTHROPIC_EFFORT` (default `medium`)

Current code behavior:

- `ANTHROPIC_API_KEY` is required in this mode; the app stops at startup without it
- the app calls the Claude Messages API through `@anthropic-ai/sdk` (`libs/core/src/ai-providers/adapters/claude/`), and the GM's tools run in the app's own process
- the SDK receives `apiKey` explicitly from `libs/core/src/ai-providers/adapters/claude/claude-client.ts`, so it reads no other credential (no `ANTHROPIC_AUTH_TOKEN`, no stored `ant auth login` profile)
- the OpenAI settings are ignored

### `openai_api`

Use this mode when you want the app billed to a normal OpenAI API organization.

Operationally:

- set `STORYWARDEN_PROVIDER=openai_api`
- set `OPENAI_API_KEY`
- optionally set `OPENAI_MODEL` (default `gpt-6.2-sol`) and `OPENAI_REASONING_EFFORT` (default `medium`)

Current code behavior:

- `OPENAI_API_KEY` is required in this mode; the app stops at startup without it
- the app calls the OpenAI Responses API directly through the official `openai` SDK, the OpenAI adapter in `libs/core/src/ai-providers/adapters/openai/`
- the GM's tools run inside the app's own process, with no MCP server process
- every request is sent with `store: false`, so OpenAI keeps no responses for later retrieval; the app keeps the session's history itself and sends it with each request (`docs/architecture/ai-adapters.md`, section 8)
- the Anthropic settings are ignored

## Non-Mixing Rule

Storywarden does not blend providers or billing modes in the same runtime.

The implementation follows that rule:

- provider selection happens in `loadAiConfig` (`libs/core/src/ai/ai-config.ts`), which hands the environment to the env reader of the adapter that owns the `STORYWARDEN_PROVIDER` value
- `anthropic_api` goes to `claudeConfigFromEnv` (`libs/core/src/ai/claude-config.ts`), which produces `{ provider: 'claude', apiKey, model, effort }`
- `openai_api` goes to `openAiConfigFromEnv` (`libs/core/src/ai/openai-config.ts`), which produces `{ provider: 'openai', apiKey, model, reasoningEffort }`
- each reader reads only its own provider's variables, so a key of the other provider in the environment is never read

So the effective runtime behavior is:

- `anthropic_api` -> the Claude Messages API with explicit Anthropic API key authentication
- `openai_api` -> the OpenAI Responses API with explicit OpenAI API key authentication

## Does The App Already Work This Way?

Yes.

The live GM runtime and the studio generation path both go through the one `AgentRuntime` of the configured provider, used by the GM session and by the campaign draft agent in `libs/play/src/application/studio/draft-agent.ts`:

- `libs/core/src/ai-providers/adapters/claude/claude-runtime.ts` (the Claude adapter) for `anthropic_api`
- `libs/core/src/ai-providers/adapters/openai/openai-runtime.ts` (the OpenAI adapter) for `openai_api`

That means the GM and the studio are billed to the same account, the one of the configured mode.

## Model And Reasoning Effort

`anthropic_api` reads `ANTHROPIC_MODEL` and `ANTHROPIC_EFFORT`, which default to `claude-opus-5-5` and `medium`. `openai_api` reads `OPENAI_MODEL` and `OPENAI_REASONING_EFFORT`, which default to `gpt-6.2-sol` and `medium`, and accepts the reasoning efforts the API knows (`none` to `max`). [`configuration.md`](configuration.md#the-default-models) says why these are the defaults, and what a session costs.

A more capable model or a higher reasoning effort uses more tokens per GM turn, so it costs more per turn. In `openai_api` mode each request also carries the session's history so far, so a long session costs more per turn than a short one; the API compacts the history once it passes 200k tokens, which keeps gpt-6.2-sol below its long-context rate (`docs/architecture/ai-adapters.md`, section 8). In `anthropic_api` mode the history is sent too, but the tools, the GM instructions and the history so far are cached between requests, and the API compacts a long session once a request reaches 150,000 input tokens (`docs/architecture/ai-adapters.md`, section 9).

## Future Guardrails

If future features are added, they should keep this separation explicit.

These changes would need separate review:

- adding Realtime API, embeddings, or other model calls outside the configured provider's `AgentRuntime`
- mixing one provider for GM turns and another provider for auxiliary tasks in the same session

If such features are added later, they should be documented as a new explicit provider mode rather than silently reusing the existing ones, as `openai_api` and `anthropic_api` each became an adapter of their own.

## Official References

- ChatGPT billing and API billing are separate:
  - https://help.openai.com/en/articles/9039756
- Responses API requests with `store: false` are not stored for later retrieval, and the caller keeps the conversation state itself:
  - https://developers.openai.com/api/docs/guides/conversation-state

## Short Answer

For Storywarden as it exists today:

- the GM runs on your own OpenAI or Anthropic API key, chosen with `STORYWARDEN_PROVIDER`
- there is no default provider and no subscription-backed mode
- every GM turn and every campaign draft is billed to that key
