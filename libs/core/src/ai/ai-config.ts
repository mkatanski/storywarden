import { z } from 'zod';
import { readOptionalEnvChoice } from '../config/env-choice';
import type { EnvInput } from '../config/env-input';
import {
  CLAUDE_API_KEY_ENV,
  CLAUDE_PROVIDER_ENV_VALUES,
  claudeAiConfigSchema,
  claudeConfigFromEnv,
  type ClaudeAiConfig
} from './claude-config';
import {
  OPENAI_API_KEY_ENV,
  OPENAI_PROVIDER_ENV_VALUES,
  openAiConfigFromEnv,
  openAiConfigSchema,
  type OpenAiConfig
} from './openai-config';
import { PROVIDER_ENV } from './provider-env';

/**
 * The AI provider config, one union member per provider, discriminated by `provider`. Every member
 * has a `model`. Add a provider's config type here, its schema to `aiConfigSchema`, and its
 * `STORYWARDEN_PROVIDER` values to `PROVIDERS`.
 */
export type AiConfig = OpenAiConfig | ClaudeAiConfig;

export const aiConfigSchema = z.discriminatedUnion('provider', [
  openAiConfigSchema,
  claudeAiConfigSchema
]);

const PROVIDER_ENV_VALUES = [...CLAUDE_PROVIDER_ENV_VALUES, ...OPENAI_PROVIDER_ENV_VALUES];

type ProviderEnvValue = (typeof PROVIDER_ENV_VALUES)[number];

type ProviderEnv = {
  /** The variable that holds the API key the adapter needs. */
  readonly apiKeyEnv: string;
  /** The adapter's env reader. */
  readonly read: (env: EnvInput) => AiConfig;
};

/** What each `STORYWARDEN_PROVIDER` value needs and the env reader of the adapter that owns it. */
const PROVIDERS: Record<ProviderEnvValue, ProviderEnv> = {
  anthropic_api: { apiKeyEnv: CLAUDE_API_KEY_ENV, read: claudeConfigFromEnv },
  openai_api: { apiKeyEnv: OPENAI_API_KEY_ENV, read: openAiConfigFromEnv }
};

/**
 * Why a GM cannot run when the environment names no provider: `STORYWARDEN_PROVIDER` has no
 * default, so the message names it, its values and the key each value needs.
 */
export const AI_PROVIDER_NOT_SET = `${PROVIDER_ENV} is not set. Set it to the AI provider the GM runs on: ${PROVIDER_ENV_VALUES.map(
  (value) => `${value} (needs ${PROVIDERS[value].apiKeyEnv})`
).join(' or ')}.`;

/**
 * Reads the AI provider config from `env`: `STORYWARDEN_PROVIDER` names the provider, and the env
 * reader of the adapter that owns the value reads the rest. Without a provider there is no config;
 * an application context that runs a GM refuses to start then (`AiModule`). Every app reads the
 * config, the MCP server included, so the readers live here, in `ai/`, which imports no provider
 * SDK; the adapters in `ai-providers/` import their config from here.
 */
export function loadAiConfig(env: EnvInput): AiConfig | undefined {
  const providerEnvValue = readOptionalEnvChoice(env, PROVIDER_ENV, PROVIDER_ENV_VALUES);

  return providerEnvValue === undefined ? undefined : PROVIDERS[providerEnvValue].read(env);
}
