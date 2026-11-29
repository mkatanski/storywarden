import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CampaignDraftBrief } from '../studio/campaign-draft-brief';

/**
 * The brief a model writes a campaign draft of `theme` from, in the campaign's play mode: its
 * instructions and the draft's JSON Schema. The draft goes back in `SubmitCampaignDraftCommand`.
 * The theme is trimmed; a blank one is refused.
 */
export class GetCampaignDraftBriefQuery extends Query<CampaignDraftBrief> {
  constructor(
    readonly campaign: CampaignContext,
    readonly theme: string
  ) {
    super();
  }
}
