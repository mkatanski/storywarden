# Billing And Auth

## Purpose

This document defines how Storywarden should use OpenAI authentication and billing modes.

The goal is to support two interchangeable runtime modes without mixing them:

- `codex_subscription`
- `openai_api`

The app should always run in exactly one mode at a time.

## Current Runtime Modes

### `codex_subscription`

Use this mode when you want the app to run through Codex using your ChatGPT account and subscription entitlement.

Operationally:

- authenticate locally with `codex login`
- choose `Sign in with ChatGPT`
- run the app with `CODEX_DM_PROVIDER=codex_subscription` or leave it unset

Current code behavior:

- this is the default provider in `libs/core/src/config/env.ts`
- no `apiKey` is passed to the SDK in this mode
- the app still uses `@openai/codex-sdk`; only the auth path differs

Important caveat:

- this does not mean unlimited usage
- Codex usage is still subject to the limits, credits, or rate-card behavior attached to your ChatGPT plan

### `openai_api`

Use this mode when you want the app billed to a normal OpenAI API organization instead of a ChatGPT subscription path.

Operationally:

- set `CODEX_DM_PROVIDER=openai_api`
- set `OPENAI_API_KEY`

Current code behavior:

- `OPENAI_API_KEY` is required in this mode
- the app still uses `@openai/codex-sdk`
- the SDK receives `apiKey` explicitly from `libs/core/src/ai/adapters/codex/codex-client.ts`

## Non-Mixing Rule

Storywarden should not blend subscription-backed usage and API-key-backed usage in the same runtime.

Current implementation already follows that rule:

- provider selection happens in `loadAiConfig` (`libs/core/src/ai/ai-config.ts`), which hands the environment to the Codex env reader (`codexConfigFromEnv` in `libs/core/src/ai/adapters/codex/config.ts`)
- the reader produces `config.ai`: `{ provider: 'codex', auth, model, reasoningEffort }`, where `auth` is `{ kind: 'subscription' }` for `codex_subscription` and `{ kind: 'api_key', apiKey }` for `openai_api`
- only `auth.kind === 'api_key'` passes `apiKey` into the SDK in `libs/core/src/ai/adapters/codex/codex-client.ts`
- if `OPENAI_API_KEY` exists in the environment but the provider is `codex_subscription`, the key is ignored by the provider layer

So the effective runtime behavior today is:

- `codex_subscription` -> Codex SDK with local ChatGPT/Codex authentication
- `openai_api` -> Codex SDK with explicit API key authentication

## Does The App Already Work This Way?

Yes.

Today the live GM runtime and studio generation path both go through the Codex SDK:

- `libs/core/src/ai/adapters/codex/codex-runtime.ts` (the Codex adapter of the `AgentRuntime` port, used by the GM session and by the campaign draft agent in `libs/play/src/application/studio/draft-agent.ts`)
- `libs/core/src/ai/adapters/codex/codex-client.ts`

That means:

- if you are logged in locally with ChatGPT/Codex and use `codex_subscription`, the app stays on the Codex subscription path
- if you switch to `openai_api`, the same app uses explicit API billing instead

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

- set `CODEX_DM_PROVIDER=openai_api`
- set `OPENAI_API_KEY`

Recommendation:

- treat this as a separate operational mode from subscription-backed use

### Model and reasoning effort

Both modes use the same `OPENAI_MODEL` and `OPENAI_REASONING_EFFORT` settings, which default to `gpt-6.2-sol` and `medium` (see the README for why).

A more capable model or a higher reasoning effort uses more tokens per GM turn. In `codex_subscription` mode that uses up the plan's Codex limits faster. In `openai_api` mode it costs more per turn.

## Future Guardrails

If future features are added, they should keep this separation explicit.

These changes would force API-style billing or at least require separate review:

- adding direct OpenAI API calls outside the Codex SDK path
- adding Responses API, Realtime API, embeddings, or other non-Codex model calls
- mixing one provider for GM turns and another provider for auxiliary tasks in the same session

If such features are added later, they should be documented as a new explicit provider mode rather than silently reusing the existing ones.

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

## Short Answer

For Storywarden as it exists today:

- yes, you can run it in a ChatGPT-subscription-backed mode
- yes, the current code already keeps that separate from API-key mode
- no, you should not assume unlimited usage beyond your plan's Codex limits
