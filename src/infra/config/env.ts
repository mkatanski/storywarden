import { loadAiConfig } from '../ai/config.js';
import type { EnvInput } from './env-input.js';
import { appConfigSchema, type AppConfig } from './types.js';

export type { EnvInput } from './env-input.js';

export function loadConfig(env: EnvInput): AppConfig {
  return appConfigSchema.parse({
    ai: loadAiConfig(env),
    dataDir: env.CODEX_DM_DATA_DIR?.trim() || '.codex-dm-data'
  });
}
