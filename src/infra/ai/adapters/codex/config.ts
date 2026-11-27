import { z } from 'zod';
import type { EnvInput } from '../../../config/env-input.js';

// Mirrors `ModelReasoningEffort` from `@openai/codex-sdk`; a type test fails when they drift.
// Which levels a model actually supports is decided by the Codex model catalog, not here.
export const codexReasoningEffortSchema = z.enum([
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
  'persistent'
]);

export type CodexReasoningEffort = z.infer<typeof codexReasoningEffortSchema>;

export const codexAiConfigSchema = z.object({
  provider: z.literal('codex'),
  auth: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('subscription') }),
    z.object({ kind: z.literal('api_key'), apiKey: z.string().min(1) })
  ]),
  model: z.string().min(1),
  reasoningEffort: codexReasoningEffortSchema
});

export type CodexAiConfig = z.infer<typeof codexAiConfigSchema>;

/** The `CODEX_DM_PROVIDER` values the Codex adapter owns. */
export const CODEX_PROVIDER_ENV_VALUES = ['codex_subscription', 'openai_api'] as const;

const codexProviderEnvSchema = z.enum(CODEX_PROVIDER_ENV_VALUES);

/**
 * Reads the Codex config from the environment. `codex_subscription` uses the stored Codex or
 * ChatGPT login; `openai_api` uses `OPENAI_API_KEY`, which subscription mode ignores.
 */
export function codexConfigFromEnv(env: EnvInput): CodexAiConfig {
  const providerEnvValue = codexProviderEnvSchema.parse(
    env.CODEX_DM_PROVIDER?.trim() || 'codex_subscription'
  );
  const apiKey = env.OPENAI_API_KEY?.trim() || undefined;

  if (providerEnvValue === 'openai_api' && !apiKey) {
    throw new Error('OPENAI_API_KEY is required when CODEX_DM_PROVIDER=openai_api');
  }

  return codexAiConfigSchema.parse({
    provider: 'codex',
    auth:
      providerEnvValue === 'openai_api' ? { kind: 'api_key', apiKey } : { kind: 'subscription' },
    model: env.OPENAI_MODEL?.trim() || 'gpt-6.2-sol',
    reasoningEffort: env.OPENAI_REASONING_EFFORT?.trim() || 'medium'
  });
}
