import { QueryBus, QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { GetSessionQuery } from '@storywarden/campaigns';
import type { CampaignContext } from '@storywarden/shared/domain';
import { requireCampaign } from '../campaign-record';
import { buildGmSessionBrief, type GmSessionBrief } from '../live-session/gm/gm-brief';
import { GetGmSessionBriefQuery } from './get-gm-session-brief.query';
import { GetRuntimeResourcesQuery } from './get-runtime-resources.query';
import { readRecentDialogue } from './gm-context-sections';

/**
 * Reads the campaign's runtime resources, so a module or policy file that fails to load fails the
 * brief, and its play mode, then the session's recap and recent dialogue, and builds the session
 * brief from them.
 */
@QueryHandler(GetGmSessionBriefQuery)
export class GetGmSessionBriefHandler implements IQueryHandler<GetGmSessionBriefQuery> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository
  ) {}

  async execute({ session }: GetGmSessionBriefQuery): Promise<GmSessionBrief> {
    const { queryBus } = this;
    // The campaign's own context, without the session's turn.
    const campaign: CampaignContext = { campaignId: session.campaignId, system: session.system };
    const { enginePolicy, policySummary, promptBundle, system } = await queryBus.execute(
      new GetRuntimeResourcesQuery(campaign)
    );
    const { playMode } = await requireCampaign(queryBus, campaign.campaignId);
    const { recap } = await queryBus.execute(new GetSessionQuery(session.sessionId));

    return buildGmSessionBrief(
      {
        playMode,
        promptBundle,
        resolutionProfiles: system.resolution?.profiles ?? [],
        enginePolicy,
        policySummary
      },
      { recap, recentDialogue: readRecentDialogue(this.eventLog, session.sessionId) }
    );
  }
}
