import { loadAiConfig } from '../ai/ai-config';
import type { EnvInput } from './env-input';
import { appConfigSchema, type AppConfig } from './app-config.types';

export type { EnvInput } from './env-input';

export function loadConfig(env: EnvInput): AppConfig {
  return appConfigSchema.parse({
    ai: loadAiConfig(env),
    dataDir: env.CODEX_DM_DATA_DIR?.trim() || '.codex-dm-data'
  });
}
