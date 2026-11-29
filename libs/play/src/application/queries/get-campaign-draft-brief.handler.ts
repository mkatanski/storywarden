import { QueryBus, QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { requireCampaign } from '../campaign-record';
import { buildCampaignDraftBrief, type CampaignDraftBrief } from '../studio/campaign-draft-brief';
import { requireDraftTheme } from '../studio/campaign-draft-theme';
import { GetCampaignDraftBriefQuery } from './get-campaign-draft-brief.query';

/**
 * Refuses a blank theme, then reads the campaign's play mode, which the brief asks the draft to
 * match.
 */
@QueryHandler(GetCampaignDraftBriefQuery)
export class GetCampaignDraftBriefHandler implements IQueryHandler<GetCampaignDraftBriefQuery> {
  constructor(private readonly queryBus: QueryBus) {}

  async execute({ campaign, theme }: GetCampaignDraftBriefQuery): Promise<CampaignDraftBrief> {
    const draftTheme = requireDraftTheme(theme);
    const { playMode } = await requireCampaign(this.queryBus, campaign.campaignId);

    return buildCampaignDraftBrief({ theme: draftTheme, playMode });
  }
}
