import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';

/**
 * The snapshot saved as checkpoint `checkpointId` in the campaign, as it was saved, or null when
 * the campaign has none: a checkpoint of another campaign is not found.
 */
export class GetCheckpointQuery extends Query<unknown> {
  constructor(
    readonly campaign: CampaignContext,
    readonly checkpointId: string
  ) {
    super();
  }
}
