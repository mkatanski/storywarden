import path from 'node:path';
import { Module, type DynamicModule } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { AgentRuntime, AiModule } from '@storywarden/core/ai';
import type { ToolProvider } from '@storywarden/core/mcp';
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
import { CharacterHandles } from './application/characters/campaign-characters';
import { LiveSessions } from './application/live-session/live-sessions';
import { LiveNarrations } from './application/live-session/narration';
import { SessionAudits } from './application/live-session/session-audit';
import { SessionHandles } from './application/live-session/session-handle';
import { databaseFileIn, LiveSessionSetups } from './application/live-session/session-setup';
import { SessionStartup } from './application/live-session/session-startup';
import { PromptBundles } from './application/ports/prompt-bundles.port';
import { TurnContextFiles } from './application/ports/turn-context-files.port';
import { StorywardenService } from './application/storywarden/storywarden.service';
import { LocalStudios } from './application/studio';
import { TOOL_PROVIDERS } from './application/tool-server/tool-providers';
import { ToolRegistries } from './application/tool-server/tool-registries';
import { ContextPortsModule } from './context-ports.module';
import { FileSystemPromptBundles } from './infrastructure/file-system-prompt-bundles';
import { FileSystemTurnContextFiles } from './infrastructure/file-system-turn-context-files';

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
 * command, query and event buses, every context library, the context port bindings, and play's own
 * providers: the facade, the live sessions, the session startup and the tool registries. Every runtime entry point creates one
 * application context of it, or of an app's root module that imports it. It exports what the MCP
 * server needs to serve the tools of one session: the game system registry, the tool registries,
 * the session startup and the turn context files.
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
        // Global, and imported once per application context: every context module's handlers
        // register on these buses when the context bootstraps.
        CqrsModule.forRoot(),
        AuditModule,
        RulesModule,
        CharactersModule,
        CombatModule,
        ChecksModule,
        CampaignsModule,
        NarrativeModule,
        gameSystems,
        ContextPortsModule.forRoot(gameSystems, characterRulesLookups)
      ],
      providers: [
        { provide: PromptBundles, useClass: FileSystemPromptBundles },
        { provide: TurnContextFiles, useClass: FileSystemTurnContextFiles },
        {
          provide: ToolRegistries,
          // Every tool class is a provider of its context's module; the registry lists their tools
          // in `TOOL_PROVIDERS` order.
          useFactory: (...tools: ToolProvider[]) => new ToolRegistries(tools),
          inject: [...TOOL_PROVIDERS]
        },
        SessionStartup,
        LocalStudios,
        CharacterHandles,
        SessionAudits,
        SessionHandles,
        LiveNarrations,
        LiveSessionSetups,
        LiveSessions,
        StorywardenService
      ],
      exports: [gameSystems, ToolRegistries, SessionStartup, TurnContextFiles]
    };
  }
}
