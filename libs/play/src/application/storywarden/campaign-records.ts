import type { QueryBus } from '@nestjs/cqrs';
import { ListCampaignsQuery } from '@storywarden/campaigns';
import type { CampaignSummary } from '../api/views.types';
import { toCampaignInfo } from '../campaign-info';

/** Every campaign with its most recent session (an open one first), or null when it has none. */
export async function listCampaignSummaries(queryBus: QueryBus): Promise<CampaignSummary[]> {
  const listings = await queryBus.execute(new ListCampaignsQuery());

  return listings.map(({ campaign, latestSession }) => ({
    ...toCampaignInfo(campaign),
    latestSession: latestSession
      ? { title: latestSession.title, status: latestSession.status }
      : null
  }));
}
