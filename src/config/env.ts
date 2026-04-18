import {
  appConfigSchema,
  appProviderSchema,
  type AppConfig
} from '../core/types.js';

type EnvInput = Record<string, string | undefined>;

export function loadConfig(env: EnvInput): AppConfig {
  const provider = appProviderSchema.parse(
    env.CODEX_DM_PROVIDER?.trim() || 'codex_subscription'
  );
  const openAiApiKey = env.OPENAI_API_KEY?.trim() || undefined;

  if (provider === 'openai_api' && !openAiApiKey) {
    throw new Error('OPENAI_API_KEY is required when CODEX_DM_PROVIDER=openai_api');
  }

  return appConfigSchema.parse({
    provider,
    openAiApiKey,
    model: env.OPENAI_MODEL?.trim() || 'gpt-5.4',
    modelReasoningEffort: env.OPENAI_REASONING_EFFORT?.trim() || 'xhigh',
    dataDir: env.CODEX_DM_DATA_DIR?.trim() || '.codex-dm-data'
  });
}
