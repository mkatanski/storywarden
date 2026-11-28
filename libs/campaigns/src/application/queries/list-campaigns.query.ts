import { Query } from '@nestjs/cqrs';
import type { CampaignListing } from '../../domain/read-models/campaign-listing.read-model';

/** Every campaign, newest first, each with its most recent session. */
export class ListCampaignsQuery extends Query<CampaignListing[]> {}
