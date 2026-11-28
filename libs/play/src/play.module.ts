import path from 'node:path';
import { Module, type DynamicModule } from '@nestjs/common';
import { AgentRuntime, AiModule } from '@storywarden/core/ai';
import { AppConfig, ConfigModule, type EnvInput } from '@storywarden/core/config';
import { DatabaseModule, DatabaseOptions } from '@storywarden/core/database';
import { AuditModule } from '@storywarden/audit';
import { RulesModule } from '@storywarden/rules';
import { databaseFileIn } from './application/live-session/session-setup';
import { ContextPortsModule } from './context-ports.module';

export type PlayModuleOptions = {
  /** The environment the configuration is read from. */
  readonly env: EnvInput;
  /**
   * The database file. By default it is `codex-dm.sqlite` in the configured data directory,
   * resolved against the working directory.
   */
  readonly dataFile?: string;
  /** Replaces the configured provider's agent runtime; specs pass a scripted one. */
  readonly agentRuntime?: AgentRuntime;
};

/**
 * The root module of the runtime: the configuration, the database and the agent runtime, the
 * context libraries that are Nest modules, and the context port bindings. Every runtime entry
 * point creates one application context of it.
 */
@Module({})
export class PlayModule {
  static forRoot({ env, dataFile, agentRuntime }: PlayModuleOptions): DynamicModule {
    const ai = AiModule.forRoot({ agentRuntime });

    return {
      module: PlayModule,
      imports: [
        ConfigModule.forRoot(env),
        ai,
        DatabaseModule.forRootAsync({
          imports: [ai],
          // Nest closes nothing when a provider fails at bootstrap, so the connection, the one
          // resource the context holds, opens only after the agent runtime was built.
          inject: [AppConfig, AgentRuntime],
          useFactory: (config: AppConfig) =>
            new DatabaseOptions(dataFile ?? databaseFileIn(path.resolve(config.dataDir)))
        }),
        AuditModule,
        RulesModule,
        ContextPortsModule
      ]
    };
  }
}
