import type { QueryBus } from '@nestjs/cqrs';
import { GetCampaignQuery, type CampaignRecord } from '@storywarden/campaigns';

/**
 * The campaign `campaignId`, through the campaigns context's query, for a handler that needs it to
 * exist: a campaign without a row fails with `Missing campaign: <id>`.
 */
export async function requireCampaign(
  queryBus: QueryBus,
  campaignId: string
): Promise<CampaignRecord> {
  const campaign = await queryBus.execute(new GetCampaignQuery(campaignId));

  if (!campaign) {
    throw new Error(`Missing campaign: ${campaignId}`);
  }

  return campaign;
}
