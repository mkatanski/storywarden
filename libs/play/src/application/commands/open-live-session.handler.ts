import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import {
  assertAdvancementDerivedStateLookupConfigured,
  CharacterRulesLookups
} from '@storywarden/characters';
import {
  EnsureCampaignCommand,
  EnsureSessionCommand,
  GetSessionQuery,
  type CampaignRecord
} from '@storywarden/campaigns';
import { AgentRuntime } from '@storywarden/core/ai';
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
import { createGmSession, type GmSession } from '../live-session/gm/gm-session';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { liveSessionIds } from '../live-session/live-session-target';
import { SessionStartup } from '../live-session/session-startup';
import { campaignContextOf, sessionContextOf } from '../play-contexts';
import { GetRuntimeResourcesQuery } from '../queries/get-runtime-resources.query';
import { GmToolRegistries } from '../tool-server/gm-tool-registries';
import { CloseAbandonedProgressCommand } from './close-abandoned-progress.command';
import {
  OpenLiveSessionCommand,
  type OpenedLiveSession,
  type OpenLiveSessionRequest
} from './open-live-session.command';

/**
 * Opens a live session, in this order: checks the campaign and session ids as path segments,
 * ensures the campaign (a new one is pinned to the default module and gets its default policy
 * file; an existing one keeps its pin and its policy files), loads its runtime resources and checks
 * that the rules lookups serve its module, ensures the session, closes what earlier processes left
 * in progress in it (once per application context), drains the pending influences, runs the
 * startup step, and opens the internal GM on the context's agent runtime with the session's tools
 * in process. A session an external GM drives gets no internal GM; its runtime holds only its
 * turn in progress. Each write is a command of its own, in that command's transaction: opening a
 * session adds none around them.
 */
@CommandHandler(OpenLiveSessionCommand)
export class OpenLiveSessionHandler implements ICommandHandler<OpenLiveSessionCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly rulesLookups: CharacterRulesLookups,
    private readonly startup: SessionStartup,
    private readonly gmTools: GmToolRegistries,
    private readonly agentRuntime: AgentRuntime,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  async execute({ request }: OpenLiveSessionCommand): Promise<OpenedLiveSession> {
    const { campaignId, sessionId } = liveSessionIds(request);
    const activeCampaign = await this.ensureCampaign(campaignId, request);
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
    const session: SessionContext = sessionContextOf(campaign, sessionId, () =>
      this.runtimes.turnOf(session)
    );

    await this.commandBus.execute(
      new EnsureSessionCommand(campaign, sessionId, request.sessionTitle ?? DEFAULT_SESSION_TITLE)
    );
    const { title } = await this.queryBus.execute(new GetSessionQuery(sessionId));
    await this.commandBus.execute(new CloseAbandonedProgressCommand(session));
    await this.commandBus.execute(new DrainNarrativeInfluencesCommand(session));
    await this.startup.run(session);

    this.runtimes.register(session, request.gm === 'external' ? null : this.openGm(session));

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
   * The internal GM on the context's agent runtime, with the session's tools in process, each call
   * a turn change as an external GM's is (`GmToolRegistries`): in the turn the GM began, and in an
   * implicit turn for a tool that writes during the opening or the wrap-up.
   */
  private openGm(session: SessionContext): GmSession {
    const { tools } = this.gmTools.forSession(session);

    return createGmSession(this.agentRuntime, { tools });
  }
}
