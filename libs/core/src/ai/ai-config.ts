import { z } from 'zod';
import { readEnvChoice } from '../config/env-choice';
import type { EnvInput } from '../config/env-input';
import {
  CLAUDE_PROVIDER_ENV_VALUES,
  claudeAiConfigSchema,
  claudeConfigFromEnv,
  type ClaudeAiConfig
} from './adapters/claude/config';
import {
  CODEX_PROVIDER_ENV_VALUES,
  codexAiConfigSchema,
  codexConfigFromEnv,
  type CodexAiConfig
} from './adapters/codex/config';

/**
 * The AI provider config, one union member per provider, discriminated by `provider`. Every member
 * has a `model`. Add a provider's config type here, its schema to `aiConfigSchema`, and its
 * `CODEX_DM_PROVIDER` values to `ENV_READERS`.
 */
export type AiConfig = CodexAiConfig | ClaudeAiConfig;

export const aiConfigSchema = z.discriminatedUnion('provider', [
  codexAiConfigSchema,
  claudeAiConfigSchema
]);

const PROVIDER_ENV_VALUES = [...CODEX_PROVIDER_ENV_VALUES, ...CLAUDE_PROVIDER_ENV_VALUES];

type ProviderEnvValue = (typeof PROVIDER_ENV_VALUES)[number];

/** The env reader of the adapter that owns each `CODEX_DM_PROVIDER` value. */
const ENV_READERS: Record<ProviderEnvValue, (env: EnvInput) => AiConfig> = {
  codex_subscription: codexConfigFromEnv,
  openai_api: codexConfigFromEnv,
  anthropic_api: claudeConfigFromEnv
};

export function loadAiConfig(env: EnvInput): AiConfig {
  const providerEnvValue = readEnvChoice(
    env,
    'CODEX_DM_PROVIDER',
    PROVIDER_ENV_VALUES,
    'codex_subscription'
  );

  return ENV_READERS[providerEnvValue](env);
}
