import type { AiConfig } from '../ai/ai-config';

/**
 * The configuration read from the environment. `loadConfig` builds it, and `ConfigModule`
 * provides it under this class as its injection token. The data directory is not part of it: it
 * also depends on the user's machine, and `resolveDataDir` finds it.
 */
export class AppConfig {
  /** `ai` is `undefined` when the environment names no AI provider (`STORYWARDEN_PROVIDER`). */
  constructor(readonly ai: AiConfig | undefined) {}
}
