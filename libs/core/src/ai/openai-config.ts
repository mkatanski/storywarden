import { z } from 'zod';
import { readEnvChoice } from '../config/env-choice';
import type { EnvInput } from '../config/env-input';
import { PROVIDER_ENV } from './provider-env';

// Mirrors `ReasoningEffort` from the `openai` SDK without its `null`. This folder must not import
// the SDK, because every app reads this config; `openai-reasoning-effort.spec.ts` next to the OpenAI
// adapter fails type checking when they drift. Which levels a model actually accepts is the API's
// call: gpt-6.2-sol rejects `none`.
export const openAiReasoningEffortSchema = z.enum([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max'
]);

export type OpenAiReasoningEffort = z.infer<typeof openAiReasoningEffortSchema>;

/**
 * gpt-6.2-sol, which the OpenAI API docs recommend for balanced everyday use: GPT-6.2 Astra
 * reasons more and costs four times as much, while game mechanics run in deterministic tools, so
 * a GM turn needs reliable tool calls and good prose more than the deepest reasoning.
 */
export const OPENAI_DEFAULT_MODEL = 'gpt-6.2-sol';

export const openAiConfigSchema = z.object({
  provider: z.literal('openai'),
  apiKey: z.string().min(1),
  model: z.string().min(1),
  reasoningEffort: openAiReasoningEffortSchema
});

export type OpenAiConfig = z.infer<typeof openAiConfigSchema>;

/** The `STORYWARDEN_PROVIDER` values the OpenAI adapter owns. */
export const OPENAI_PROVIDER_ENV_VALUES = ['openai_api'] as const;

/** The variable that holds the API key the OpenAI adapter needs. */
export const OPENAI_API_KEY_ENV = 'OPENAI_API_KEY';

/** Reads the OpenAI API config from the environment; `OPENAI_API_KEY` is required. */
export function openAiConfigFromEnv(env: EnvInput): OpenAiConfig {
  const apiKey = env[OPENAI_API_KEY_ENV]?.trim();

  if (!apiKey) {
    throw new Error(`${OPENAI_API_KEY_ENV} is required when ${PROVIDER_ENV}=openai_api`);
  }

  return openAiConfigSchema.parse({
    provider: 'openai',
    apiKey,
    model: env.OPENAI_MODEL?.trim() || OPENAI_DEFAULT_MODEL,
    reasoningEffort: readEnvChoice(
      env,
      'OPENAI_REASONING_EFFORT',
      openAiReasoningEffortSchema.options,
      'medium'
    )
  });
}
