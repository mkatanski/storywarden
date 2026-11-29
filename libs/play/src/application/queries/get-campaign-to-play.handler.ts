import { QueryBus, QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { GetCampaignQuery, type CampaignRecord } from '@storywarden/campaigns';
import { GetSystemModuleQuery } from '@storywarden/game-systems';
import type { CampaignNotFound, UseCaseResult } from '../api/results.types';
import { GetCampaignToPlayQuery } from './get-campaign-to-play.query';

/**
 * Reads the campaign (campaigns' `GetCampaignQuery`) and loads its pinned module
 * (`GetSystemModuleQuery`), which fails with `Installed system not found: <id>@<version>` for a
 * module that is not installed, so no campaign that cannot be played is handed out.
 */
@QueryHandler(GetCampaignToPlayQuery)
export class GetCampaignToPlayHandler implements IQueryHandler<GetCampaignToPlayQuery> {
  constructor(private readonly queryBus: QueryBus) {}

  async execute({
    campaignId
  }: GetCampaignToPlayQuery): Promise<UseCaseResult<CampaignRecord, CampaignNotFound>> {
    const campaign = await this.queryBus.execute(new GetCampaignQuery(campaignId));

    if (!campaign) {
      return { ok: false, error: { kind: 'campaign_not_found', campaignId } };
    }

    await this.queryBus.execute(
      new GetSystemModuleQuery({
        systemModuleId: campaign.systemModuleId,
        systemModuleVersion: campaign.systemModuleVersion
      })
    );

    return { ok: true, value: campaign };
  }
}
