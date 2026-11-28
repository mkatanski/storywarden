import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { NarrativeStateSnapshot } from '../../domain/narrative-state.types';

/** The relationships, consequences and threads of the campaign, by category. */
export class ListNarrativeStateQuery extends Query<NarrativeStateSnapshot> {
  constructor(readonly campaign: CampaignContext) {
    super();
  }
}
