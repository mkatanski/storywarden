# Billing And Auth

## Purpose

This document defines how Storywarden uses OpenAI and Anthropic authentication and billing modes.

The goal is to support interchangeable runtime modes without mixing them:

- `codex_subscription`
- `openai_api`
- `anthropic_api`

The app should always run in exactly one mode at a time.

## Current Runtime Modes

### `codex_subscription`

Use this mode when you want the app to run through Codex using your ChatGPT account and subscription entitlement.

Operationally:

- authenticate locally with `codex login`
- choose `Sign in with ChatGPT`
- run the app with `CODEX_DM_PROVIDER=codex_subscription` or leave it unset

Current code behavior:

- this is the default provider (`loadAiConfig` in `libs/core/src/ai/ai-config.ts`)
- the app runs the GM through `@openai/codex-sdk`, the Codex adapter in `libs/core/src/ai/adapters/codex/`
- no API key is passed to the SDK: Codex uses the stored login, and `OPENAI_API_KEY` is ignored

Important caveat:

- this does not mean unlimited usage
- Codex usage is still subject to the limits, credits, or rate-card behavior attached to your ChatGPT plan

### `openai_api`

Use this mode when you want the app billed to a normal OpenAI API organization instead of a ChatGPT subscription path.

Operationally:

- set `CODEX_DM_PROVIDER=openai_api`
- set `OPENAI_API_KEY`
- no `codex login` is needed

Current code behavior:

- `OPENAI_API_KEY` is required in this mode; the app stops at startup without it
- the app calls the OpenAI Responses API directly through the official `openai` SDK, the OpenAI adapter in `libs/core/src/ai/adapters/openai/`; Codex is not involved
- the GM's tools run inside the app's own process, with no MCP server process
- every request is sent with `store: false`, so OpenAI keeps no responses for later retrieval; the app keeps the session's history itself and sends it with each request (`docs/architecture/ai-adapters.md`, section 8)

### `anthropic_api`

Use this mode when you want the GM and the campaign studio to run on Claude, billed to your own Anthropic API account.

Operationally:

- set `CODEX_DM_PROVIDER=anthropic_api`
- set `ANTHROPIC_API_KEY`
- optionally set `ANTHROPIC_MODEL` (default `claude-opus-5-5`) and `ANTHROPIC_EFFORT` (default `medium`)

Current code behavior:

- `ANTHROPIC_API_KEY` is required in this mode; the app stops at startup without it
- no `codex login` is needed
- the app calls the Claude Messages API through `@anthropic-ai/sdk` (`libs/core/src/ai/adapters/claude/`); no Codex subprocess runs, and the GM's tools run in the app's own process
- the SDK receives `apiKey` explicitly from `libs/core/src/ai/adapters/claude/claude-client.ts`, so it reads no other credential (no `ANTHROPIC_AUTH_TOKEN`, no stored `ant auth login` profile)
- the OpenAI settings are ignored

## Non-Mixing Rule

Storywarden should not blend subscription-backed usage and API-key-backed usage in the same runtime.

Current implementation already follows that rule:

- provider selection happens in `loadAiConfig` (`libs/core/src/ai/ai-config.ts`), which hands the environment to the env reader of the adapter that owns the `CODEX_DM_PROVIDER` value
- `codex_subscription` goes to `codexConfigFromEnv` (`libs/core/src/ai/adapters/codex/config.ts`), which produces `{ provider: 'codex', model, reasoningEffort }` and has no place for a key
- `openai_api` goes to `openAiConfigFromEnv` (`libs/core/src/ai/adapters/openai/config.ts`), which produces `{ provider: 'openai', apiKey, model, reasoningEffort }`
- `anthropic_api` goes to `claudeConfigFromEnv` (`libs/core/src/ai/adapters/claude/config.ts`), which produces `{ provider: 'claude', apiKey, model, effort }`
- if `OPENAI_API_KEY` exists in the environment but the provider is `codex_subscription`, the key is ignored by the provider layer
- with `anthropic_api` the OpenAI settings are never read

So the effective runtime behavior today is:

- `codex_subscription` -> Codex SDK with local ChatGPT/Codex authentication
- `openai_api` -> the OpenAI Responses API with explicit API key authentication
- `anthropic_api` -> the Claude Messages API with explicit Anthropic API key authentication

## Does The App Already Work This Way?

Yes.

The live GM runtime and the studio generation path both go through the one `AgentRuntime` of the configured provider, used by the GM session and by the campaign draft agent in `libs/play/src/application/studio/draft-agent.ts`:

- `libs/core/src/ai/adapters/codex/codex-runtime.ts` (the Codex adapter) for `codex_subscription`
- `libs/core/src/ai/adapters/openai/openai-runtime.ts` (the OpenAI adapter) for `openai_api`
- `libs/core/src/ai/adapters/claude/claude-runtime.ts` (the Claude adapter) for `anthropic_api`

That means:

- if you are logged in locally with ChatGPT/Codex and use `codex_subscription`, the app stays on the Codex subscription path
- if you switch to `openai_api` or `anthropic_api`, the same app uses explicit API billing instead, for the GM and the studio alike

## Practical Guidance

### If you want subscription-backed usage

Use this setup:

- run `codex login`
- sign in with ChatGPT
- keep `CODEX_DM_PROVIDER` unset or set it to `codex_subscription`
- do not rely on `OPENAI_API_KEY`

Recommendation:

- even though `OPENAI_API_KEY` is ignored in subscription mode, prefer leaving it unset in the shell/session to avoid confusion

### If you want API-backed usage

Use this setup:

- set `CODEX_DM_PROVIDER=openai_api` and `OPENAI_API_KEY`, or
- set `CODEX_DM_PROVIDER=anthropic_api` and `ANTHROPIC_API_KEY`

Recommendation:

- treat this as a separate operational mode from subscription-backed use

### Model and reasoning effort

Both OpenAI modes read `OPENAI_MODEL` and `OPENAI_REASONING_EFFORT`, which default to `gpt-6.2-sol` and `medium` (see the README for why). Each mode accepts the reasoning efforts its own SDK knows: the Codex SDK's levels in `codex_subscription` mode, the API's (`none` to `max`) in `openai_api` mode. `anthropic_api` reads `ANTHROPIC_MODEL` and `ANTHROPIC_EFFORT`, which default to `claude-opus-5-5` and `medium`.

A more capable model or a higher reasoning effort uses more tokens per GM turn. In `codex_subscription` mode that uses up the plan's Codex limits faster. In `openai_api` and `anthropic_api` mode it costs more per turn. In `openai_api` mode each request also carries the session's history so far, so a long session costs more per turn than a short one; the API compacts the history once it passes 200k tokens, which keeps gpt-6.2-sol below its long-context rate (`docs/architecture/ai-adapters.md`, section 8). In `anthropic_api` mode the history is sent too, but the tools, the GM instructions and the history so far are cached between requests, and the API compacts a long session once a request reaches 150,000 input tokens (`docs/architecture/ai-adapters.md`, section 9).

## Future Guardrails

If future features are added, they should keep this separation explicit.

These changes would force API-style billing or at least require separate review:

- adding direct OpenAI API calls to `codex_subscription` mode
- adding Realtime API, embeddings, or other model calls outside the configured provider's `AgentRuntime`
- mixing one provider for GM turns and another provider for auxiliary tasks in the same session

If such features are added later, they should be documented as a new explicit provider mode rather than silently reusing the existing ones, as `openai_api` became its own adapter instead of a Codex setting and `anthropic_api` was added as its own mode.

## Official References

OpenAI states that:

- Codex is included with eligible ChatGPT plans and can be controlled programmatically with the Codex SDK:
  - https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan
- ChatGPT billing and API billing are separate:
  - https://help.openai.com/en/articles/9039756
- Sign in with ChatGPT links your ChatGPT identity to an API account and stores local credentials for Codex usage:
  - https://help.openai.com/en/articles/11381614-codex-codex-andsign-in-with-chatgpt
- Codex usage remains subject to plan-specific limits / credits / rate cards:
  - https://help.openai.com/en/articles/20001106-codex-rate-card
- Responses API requests with `store: false` are not stored for later retrieval, and the caller keeps the conversation state itself:
  - https://developers.openai.com/api/docs/guides/conversation-state

## Short Answer

For Storywarden as it exists today:

- yes, you can run it in a ChatGPT-subscription-backed mode
- yes, the current code already keeps that separate from API-key mode
- no, you should not assume unlimited usage beyond your plan's Codex limits
