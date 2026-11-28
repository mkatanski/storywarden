import type { AiConfig } from '../ai/ai-config';

/**
 * The configuration read from the environment. `loadConfig` builds it, and `ConfigModule`
 * provides it under this class as its injection token.
 */
export class AppConfig {
  constructor(
    /** Where campaigns and the database live, relative to the working directory unless absolute. */
    readonly dataDir: string,
    readonly ai: AiConfig
  ) {}
}
