import type { AiConfig } from '../ai/ai-config';

/**
 * The configuration read from the environment. `ConfigModule` provides it; this abstract class is
 * its injection token, and `loadConfig` returns a plain object of its shape.
 */
export abstract class AppConfig {
  /** Where campaigns and the database live, relative to the working directory unless absolute. */
  abstract readonly dataDir: string;
  abstract readonly ai: AiConfig;
}
