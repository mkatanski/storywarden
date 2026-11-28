import { Global, Module, type DynamicModule } from '@nestjs/common';
import { AppConfig } from './app-config';
import { loadConfig } from './env';
import type { EnvInput } from './env-input';

/** The configuration of the application context, read from the environment it was given. */
@Global()
@Module({})
export class ConfigModule {
  /**
   * Provides the `AppConfig` that `loadConfig` reads from `env` when the context starts; an
   * invalid value fails the bootstrap with `loadConfig`'s error.
   */
  static forRoot(env: EnvInput): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: AppConfig, useFactory: () => loadConfig(env) }],
      exports: [AppConfig]
    };
  }
}
