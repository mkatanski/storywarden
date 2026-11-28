import { Query } from '@nestjs/cqrs';
import type { CampaignRecord } from '../../domain/campaign.types';

/** The campaign `campaignId`, or null when there is none. */
export class GetCampaignQuery extends Query<CampaignRecord | null> {
  constructor(readonly campaignId: string) {
    super();
  }
}
