import path from 'node:path';
import { Module, type DynamicModule } from '@nestjs/common';
import { AgentRuntime, AiModule } from '@storywarden/core/ai';
import { AppConfig, ConfigModule, type EnvInput } from '@storywarden/core/config';
import { DatabaseModule, DatabaseOptions } from '@storywarden/core/database';
import { AuditModule } from '@storywarden/audit';
import { CampaignsModule } from '@storywarden/campaigns';
import { CharacterRulesLookups, CharactersModule } from '@storywarden/characters';
import { NarrativeModule } from '@storywarden/narrative';
import { ChecksModule } from '@storywarden/checks';
import { CombatModule } from '@storywarden/combat';
import { RulesModule } from '@storywarden/rules';
import { GameSystemsModule } from '@storywarden/game-systems';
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
  /**
   * The folder of the installed system modules, which the entry point resolves (`AppPaths`); specs
   * pass the repository's.
   */
  readonly systemsRoot: string;
  /** Replaces the configured provider's agent runtime; specs pass a scripted one. */
  readonly agentRuntime?: AgentRuntime;
  /**
   * Replaces the character rules lookups that the pinned modules' advancement providers serve;
   * specs pass their own.
   */
  readonly characterRulesLookups?: CharacterRulesLookups;
};

/**
 * The root module of the runtime: the configuration, the database and the agent runtime, the
 * context libraries that are Nest modules, and the context port bindings. Every runtime entry
 * point creates one application context of it.
 */
@Module({})
export class PlayModule {
  static forRoot({
    env,
    dataFile,
    systemsRoot,
    agentRuntime,
    characterRulesLookups
  }: PlayModuleOptions): DynamicModule {
    const ai = AiModule.forRoot({ agentRuntime });
    const gameSystems = GameSystemsModule.forRoot({ systemsRoot });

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
        CharactersModule,
        CombatModule,
        ChecksModule,
        CampaignsModule,
        NarrativeModule,
        gameSystems,
        ContextPortsModule.forRoot(gameSystems, characterRulesLookups)
      ]
    };
  }
}
