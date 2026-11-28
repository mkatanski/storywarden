import { z } from 'zod';
import type { EnvInput } from '../config/env-input.js';
import {
  CODEX_PROVIDER_ENV_VALUES,
  codexAiConfigSchema,
  codexConfigFromEnv,
  type CodexAiConfig
} from './adapters/codex/config.js';

/**
 * The AI provider config, one union member per provider, discriminated by `provider`. Every member
 * has a `model`. Add a provider's config type here, its schema to `aiConfigSchema`, and its
 * `CODEX_DM_PROVIDER` values to `ENV_READERS`.
 */
export type AiConfig = CodexAiConfig;

export const aiConfigSchema = z.discriminatedUnion('provider', [codexAiConfigSchema]);

const providerEnvSchema = z.enum([...CODEX_PROVIDER_ENV_VALUES]);

type ProviderEnvValue = z.infer<typeof providerEnvSchema>;

/** The env reader of the adapter that owns each `CODEX_DM_PROVIDER` value. */
const ENV_READERS: Record<ProviderEnvValue, (env: EnvInput) => AiConfig> = {
  codex_subscription: codexConfigFromEnv,
  openai_api: codexConfigFromEnv
};

export function loadAiConfig(env: EnvInput): AiConfig {
  const providerEnvValue = providerEnvSchema.parse(
    env.CODEX_DM_PROVIDER?.trim() || 'codex_subscription'
  );

  return ENV_READERS[providerEnvValue](env);
}
