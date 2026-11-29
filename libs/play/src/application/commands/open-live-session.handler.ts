import path from 'node:path';
import { Optional } from '@nestjs/common';
import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import {
  assertAdvancementDerivedStateLookupConfigured,
  CharacterRulesLookups
} from '@storywarden/characters';
import { DatabaseOptions } from '@storywarden/core/database';
import {
  EnsureCampaignCommand,
  EnsureSessionCommand,
  GetSessionQuery,
  type CampaignRecord
} from '@storywarden/campaigns';
import { AgentRuntime, type AgentToolAccess } from '@storywarden/core/ai';
import { GameSystemsOptions } from '@storywarden/game-systems';
import { DrainNarrativeInfluencesCommand } from '@storywarden/narrative';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  DEFAULT_CAMPAIGN_LOCALE,
  DEFAULT_CAMPAIGN_NAME,
  DEFAULT_CAMPAIGN_POLICY_VERSION,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION,
  DEFAULT_SESSION_TITLE
} from '../live-session/defaults';
import { createGmSession } from '../live-session/gm/gm-session';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { liveSessionTargetIn, type LiveSessionTarget } from '../live-session/live-session-target';
import { SessionStartup } from '../live-session/session-startup';
import { campaignContextOf, sessionContextOf } from '../play-contexts';
import { TurnContextFiles } from '../ports/turn-context-files.port';
import { GetRuntimeResourcesQuery } from '../queries/get-runtime-resources.query';
import { buildMcpServerLaunch } from '../tool-server/launch';
import { McpServerEntry } from '../tool-server/mcp-server-entry';
import { ToolRegistries } from '../tool-server/tool-registries';
import {
  OpenLiveSessionCommand,
  type OpenedLiveSession,
  type OpenLiveSessionRequest
} from './open-live-session.command';

/**
 * Opens a live session, in this order: checks the campaign and session ids as path segments,
 * ensures the campaign (a new one is pinned to the default module and gets its default policy
 * file; an existing one keeps its pin and its policy files), loads its runtime resources and checks
 * that the rules lookups serve its module, ensures the session, drains the pending influences, runs
 * the startup step, and opens the internal GM with the session's tools, in process and, when the
 * context has an MCP server entry, as the launch of the MCP server process. A session an external GM
 * drives gets no internal GM; its runtime holds only its turn in progress. Each write is a command of
 * its own, in that command's transaction: opening a session adds none around them.
 */
@CommandHandler(OpenLiveSessionCommand)
export class OpenLiveSessionHandler implements ICommandHandler<OpenLiveSessionCommand> {
  constructor(
    private readonly database: DatabaseOptions,
    private readonly systemsOptions: GameSystemsOptions,
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly rulesLookups: CharacterRulesLookups,
    private readonly startup: SessionStartup,
    private readonly toolRegistries: ToolRegistries,
    private readonly turnContextFiles: TurnContextFiles,
    private readonly agentRuntime: AgentRuntime,
    private readonly runtimes: LiveSessionRuntimes,
    @Optional() private readonly mcpServerEntry?: McpServerEntry
  ) {}

  async execute({ request }: OpenLiveSessionCommand): Promise<OpenedLiveSession> {
    const target = liveSessionTargetIn(path.dirname(this.database.file), request);
    const activeCampaign = await this.ensureCampaign(target.campaignId, request);
    const campaign = campaignContextOf(activeCampaign);
    const { system } = await this.queryBus.execute(new GetRuntimeResourcesQuery(campaign));

    assertAdvancementDerivedStateLookupConfigured({
      system,
      advancementDerivedStateLookup:
        this.rulesLookups.advancementDerivedStateLookup(activeCampaign),
      consumer: 'createLiveSession'
    });

    // The session's turn is its live session's turn in progress, read from the runtime the session
    // value keys; until the runtime is registered below, there is none.
    const session: SessionContext = sessionContextOf(campaign, target.sessionId, () =>
      this.runtimes.turnOf(session)
    );

    await this.commandBus.execute(
      new EnsureSessionCommand(
        campaign,
        target.sessionId,
        request.sessionTitle ?? DEFAULT_SESSION_TITLE
      )
    );
    const { title } = await this.queryBus.execute(new GetSessionQuery(target.sessionId));
    await this.commandBus.execute(new DrainNarrativeInfluencesCommand(session));
    await this.startup.run(session);

    this.runtimes.register(
      session,
      request.gm === 'external'
        ? null
        : createGmSession({
            runtime: this.agentRuntime,
            toolAccess: this.gmToolAccess(target, activeCampaign, session),
            turnContextFiles: this.turnContextFiles,
            ...target.gmPaths
          })
    );

    return { campaign: activeCampaign, session, title };
  }

  private ensureCampaign(
    campaignId: string,
    request: OpenLiveSessionRequest
  ): Promise<CampaignRecord> {
    return this.commandBus.execute(
      new EnsureCampaignCommand({
        id: campaignId,
        name: request.campaignName ?? DEFAULT_CAMPAIGN_NAME,
        playMode: request.playMode ?? 'solo',
        pin: {
          systemModuleId: DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
          systemModuleVersion: DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
        },
        locale: DEFAULT_CAMPAIGN_LOCALE,
        activePolicyVersion: DEFAULT_CAMPAIGN_POLICY_VERSION
      })
    );
  }

  /**
   * The GM's tools: in process and as a stdio MCP server; each runtime uses the path it
   * supports.
   */
  private gmToolAccess(
    target: LiveSessionTarget,
    campaign: CampaignRecord,
    session: SessionContext
  ): AgentToolAccess {
    return {
      tools: this.toolRegistries.create({ turnContextAvailable: true }).forSession(session).tools,
      mcpStdio:
        this.mcpServerEntry &&
        buildMcpServerLaunch(this.mcpServerEntry.path, {
          campaignId: target.campaignId,
          dataFile: this.database.file,
          systemsRoot: this.systemsOptions.systemsRoot,
          systemId: campaign.systemModuleId,
          systemVersion: campaign.systemModuleVersion,
          sessionId: target.sessionId,
          turnContextFile: target.gmPaths.turnContextFile
        })
    };
  }
}
