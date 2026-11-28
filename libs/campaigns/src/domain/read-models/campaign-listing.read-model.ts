import type { CampaignRecord } from '../campaign.types';
import type { SessionRecord } from '../session.types';

/** A campaign with its most recent session (an open one first), or null when it has none. */
export type CampaignListing = {
  campaign: CampaignRecord;
  latestSession: SessionRecord | null;
};
