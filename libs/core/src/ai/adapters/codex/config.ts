import { z } from 'zod';
import { readEnvChoice } from '../../../config/env-choice';
import type { EnvInput } from '../../../config/env-input';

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
  model: z.string().min(1),
  reasoningEffort: codexReasoningEffortSchema
});

export type CodexAiConfig = z.infer<typeof codexAiConfigSchema>;

/** The `CODEX_DM_PROVIDER` values the Codex adapter owns. */
export const CODEX_PROVIDER_ENV_VALUES = ['codex_subscription'] as const;

/**
 * Reads the Codex config from the environment. Codex runs on the stored Codex or ChatGPT login;
 * an API key belongs to the OpenAI adapter (`openai_api`), so this reader ignores it.
 */
export function codexConfigFromEnv(env: EnvInput): CodexAiConfig {
  return codexAiConfigSchema.parse({
    provider: 'codex',
    model: env.OPENAI_MODEL?.trim() || 'gpt-6.2-sol',
    reasoningEffort: readEnvChoice(
      env,
      'OPENAI_REASONING_EFFORT',
      codexReasoningEffortSchema.options,
      'medium'
    )
  });
}
