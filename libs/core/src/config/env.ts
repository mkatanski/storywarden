import { loadAiConfig } from '../ai/ai-config';
import { AppConfig } from './app-config';
import { appConfigSchema } from './app-config.types';
import type { EnvInput } from './env-input';

export type { EnvInput } from './env-input';

/**
 * Reads the configuration from `env`. A variable with a value it does not take fails with an
 * error that names the variable.
 */
export function loadConfig(env: EnvInput): AppConfig {
  const { dataDir, ai } = appConfigSchema.parse({
    ai: loadAiConfig(env),
    dataDir: env.CODEX_DM_DATA_DIR?.trim() || '.codex-dm-data'
  });

  return new AppConfig(dataDir, ai);
}
