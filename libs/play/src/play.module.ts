import { Module, type DynamicModule, type Type } from '@nestjs/common';
import { CqrsModule, QueryBus } from '@nestjs/cqrs';
import { AgentRuntime } from '@storywarden/core/ai';
import type { ToolProvider } from '@storywarden/core/mcp';
import {
  AppConfig,
  ConfigModule,
  resolveDatabaseFile,
  type EnvInput,
  type UserMachine
} from '@storywarden/core/config';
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
import { BeginGmTurnHandler } from './application/commands/begin-gm-turn.handler';
import { BeginSessionOpeningHandler } from './application/commands/begin-session-opening.handler';
import { BeginSessionWrapUpHandler } from './application/commands/begin-session-wrap-up.handler';
import { CloseAbandonedProgressHandler } from './application/commands/close-abandoned-progress.handler';
import { CompleteGmTurnHandler } from './application/commands/complete-gm-turn.handler';
import { DraftCampaignHandler } from './application/commands/draft-campaign.handler';
import { EndSessionWithoutWrapUpHandler } from './application/commands/end-session-without-wrap-up.handler';
import { FailGmTurnHandler } from './application/commands/fail-gm-turn.handler';
import { FailSessionOpeningHandler } from './application/commands/fail-session-opening.handler';
import { FailSessionWrapUpHandler } from './application/commands/fail-session-wrap-up.handler';
import { NarrateOpeningHandler } from './application/commands/narrate-opening.handler';
import { OpenExternalGmSessionHandler } from './application/commands/open-external-gm-session.handler';
import { OpenImplicitTurnHandler } from './application/commands/open-implicit-turn.handler';
import { OpenLiveSessionHandler } from './application/commands/open-live-session.handler';
import { PlayTurnHandler } from './application/commands/play-turn.handler';
import { RecordSessionOpeningHandler } from './application/commands/record-session-opening.handler';
import { RecordSessionWrapUpHandler } from './application/commands/record-session-wrap-up.handler';
import { SetUpCampaignHandler } from './application/commands/set-up-campaign.handler';
import { SubmitCampaignDraftHandler } from './application/commands/submit-campaign-draft.handler';
import { WrapUpSessionHandler } from './application/commands/wrap-up-session.handler';
import { LiveSessionRuntimes } from './application/live-session/live-session-runtimes';
import { LiveSessions } from './application/live-session/live-sessions';
import { SessionHandles } from './application/live-session/session-handle';
import { SessionStartup } from './application/live-session/session-startup';
import { TurnChanges } from './application/live-session/turn-changes';
import { PromptBundles } from './application/ports/prompt-bundles.port';
import { ExplainTurnHandler } from './application/queries/explain-turn.handler';
import { GetCampaignDraftBriefHandler } from './application/queries/get-campaign-draft-brief.handler';
import { GetCampaignToPlayHandler } from './application/queries/get-campaign-to-play.handler';
import { GetGmSessionBriefHandler } from './application/queries/get-gm-session-brief.handler';
import { GetLifecycleContextHandler } from './application/queries/get-lifecycle-context.handler';
import { GetOpeningKindHandler } from './application/queries/get-opening-kind.handler';
import { GetRuntimeResourcesHandler } from './application/queries/get-runtime-resources.handler';
import { GetTurnContextHandler } from './application/queries/get-turn-context.handler';
import { StorywardenService } from './application/storywarden/storywarden.service';
import { ExternalGmToolRegistries } from './application/tool-server/external-gm-tool-registries';
import { TOOL_PROVIDERS } from './application/tool-server/tool-providers';
import { ToolRegistries } from './application/tool-server/tool-registries';
import { ContextPortsModule } from './context-ports.module';
import { FileSystemPromptBundles } from './infrastructure/file-system-prompt-bundles';
import { HOST_TOOL_PROVIDERS } from './presenters/mcp/host-tool-providers';
import { HostToolRegistries } from './presenters/mcp/host-tool-registries';

export type PlayModuleOptions = {
  /** The environment the configuration is read from. */
  readonly env: EnvInput;
  /**
   * The database file. By default it is `storywarden.sqlite` in the data directory that
   * `resolveDataDir` finds for `env` and `machine`, resolved against the working directory.
   */
  readonly dataFile?: string;
  /**
   * The user's machine, which the app reads from the process, for the default data directory when
   * neither `dataFile` nor `STORYWARDEN_DATA_DIR` names one. Specs name one of those instead.
   */
  readonly machine?: UserMachine;
  /**
   * The folder of the installed system modules, which the app resolves (`AppPaths`); specs pass the
   * repository's.
   */
  readonly systemsRoot: string;
  /**
   * The module that provides the `AgentRuntime` play's internal GM and campaign draft agent run on.
   * The app chooses it, so a process that runs no GM loads no provider SDK: the TUI passes
   * `AiModule` (play's `/ai-providers`), the configured provider's adapter, which fails the
   * bootstrap when the environment names none; the MCP server, whose client's model is the GM,
   * `AgentRuntimeModule.forRuntime(new UnconfiguredAgentRuntime())`; specs a scripted runtime.
   */
  readonly ai: Type<unknown> | DynamicModule;
  /**
   * Replaces the character rules lookups that the pinned modules' advancement providers serve;
   * specs pass their own.
   */
  readonly characterRulesLookups?: CharacterRulesLookups;
};

/**
 * The root module of the runtime: the configuration, the database and the agent runtime, the
 * command, query and event buses, every context library, the context port bindings, and play's own
 * providers: the facade, the live sessions and their runtimes, the handlers of play's commands and
 * queries (the live session's opening, turn, wrap-up and campaign draft, the turn explanation and
 * the GM's context, and the turn, opening and wrap-up operations an external GM drives), the
 * session startup, the tool registries, and the MCP server's host mode: play's own tools and the
 * registries that bind them and the session tools to a client connection. The apps' root modules
 * import it (the TUI's `TuiModule`, the MCP server's `McpServerModule`), and play's `testing/`
 * creates an application context of it for specs (`createPlayApplication`). It exports what the
 * MCP server serves its clients with: the host tool registries.
 */
@Module({})
export class PlayModule {
  static forRoot({
    env,
    dataFile,
    machine,
    systemsRoot,
    ai,
    characterRulesLookups
  }: PlayModuleOptions): DynamicModule {
    const gameSystems = GameSystemsModule.forRoot({ systemsRoot });

    return {
      module: PlayModule,
      imports: [
        ConfigModule.forRoot(env),
        ai,
        DatabaseModule.forRootAsync({
          imports: [ai],
          // Nest closes nothing when a provider fails at bootstrap, so the connection, the one
          // resource the context holds, opens only after the configuration was read and the agent
          // runtime was built.
          inject: [AppConfig, AgentRuntime],
          useFactory: () => new DatabaseOptions(dataFile ?? resolveDatabaseFile(env, machine))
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
        {
          provide: ToolRegistries,
          // Every tool class is a provider of its context's module; the registry lists their tools
          // in `TOOL_PROVIDERS` order.
          useFactory: (...tools: ToolProvider[]) => new ToolRegistries(tools),
          inject: [...TOOL_PROVIDERS]
        },
        SessionStartup,
        CharacterHandles,
        LiveSessionRuntimes,
        SessionHandles,
        LiveSessions,
        StorywardenService,
        OpenLiveSessionHandler,
        NarrateOpeningHandler,
        PlayTurnHandler,
        WrapUpSessionHandler,
        DraftCampaignHandler,
        SubmitCampaignDraftHandler,
        ExplainTurnHandler,
        GetRuntimeResourcesHandler,
        GetTurnContextHandler,
        GetLifecycleContextHandler,
        GetGmSessionBriefHandler,
        GetOpeningKindHandler,
        TurnChanges,
        BeginGmTurnHandler,
        CompleteGmTurnHandler,
        FailGmTurnHandler,
        OpenImplicitTurnHandler,
        CloseAbandonedProgressHandler,
        BeginSessionOpeningHandler,
        RecordSessionOpeningHandler,
        FailSessionOpeningHandler,
        BeginSessionWrapUpHandler,
        RecordSessionWrapUpHandler,
        FailSessionWrapUpHandler,
        EndSessionWithoutWrapUpHandler,
        ExternalGmToolRegistries,
        GetCampaignDraftBriefHandler,
        OpenExternalGmSessionHandler,
        SetUpCampaignHandler,
        GetCampaignToPlayHandler,
        ...HOST_TOOL_PROVIDERS,
        {
          provide: HostToolRegistries,
          // Play's own tool classes, in `HOST_TOOL_PROVIDERS` order, come after the services the
          // registries bind them with.
          useFactory: (
            toolRegistries: ToolRegistries,
            externalGmTools: ExternalGmToolRegistries,
            characterHandles: CharacterHandles,
            turnChanges: TurnChanges,
            queryBus: QueryBus,
            ...hostTools: ToolProvider[]
          ) =>
            new HostToolRegistries(hostTools, toolRegistries, {
              characterHandles,
              externalGmTools,
              turnChanges,
              queryBus
            }),
          inject: [
            ToolRegistries,
            ExternalGmToolRegistries,
            CharacterHandles,
            TurnChanges,
            QueryBus,
            ...HOST_TOOL_PROVIDERS
          ]
        }
      ],
      exports: [HostToolRegistries]
    };
  }
}
