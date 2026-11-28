import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { CampaignListing } from '../../domain/read-models/campaign-listing.read-model';
import { CampaignRepository } from '../ports/campaign.repository';
import { SessionRepository } from '../ports/session.repository';
import { ListCampaignsQuery } from './list-campaigns.query';

/** Reads every campaign row, and the first of each campaign's sessions in their listing order. */
@QueryHandler(ListCampaignsQuery)
export class ListCampaignsHandler implements IQueryHandler<ListCampaignsQuery> {
  constructor(
    private readonly campaigns: CampaignRepository,
    private readonly sessions: SessionRepository
  ) {}

  execute(): Promise<CampaignListing[]> {
    return promiseTry(() =>
      this.campaigns.list().map((campaign) => ({
        campaign,
        latestSession: this.sessions.listByCampaign(campaign.id).at(0) ?? null
      }))
    );
  }
}
