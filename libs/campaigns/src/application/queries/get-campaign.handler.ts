import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { CampaignRecord } from '../../domain/campaign.types';
import { CampaignRepository } from '../ports/campaign.repository';
import { GetCampaignQuery } from './get-campaign.query';

/** Reads the campaign's row. */
@QueryHandler(GetCampaignQuery)
export class GetCampaignHandler implements IQueryHandler<GetCampaignQuery> {
  constructor(private readonly campaigns: CampaignRepository) {}

  execute({ campaignId }: GetCampaignQuery): Promise<CampaignRecord | null> {
    return promiseTry(() => this.campaigns.get(campaignId));
  }
}
