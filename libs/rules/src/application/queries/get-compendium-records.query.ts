import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CompendiumRecord, SearchCompendiumRequest } from '../../domain/rules-lookup.types';

/**
 * The compendium records of one kind that match the text query and every facet filter of the
 * request, in the rules pack of the module the campaign is pinned to.
 */
export class GetCompendiumRecordsQuery extends Query<CompendiumRecord[]> {
  constructor(
    readonly campaign: CampaignContext,
    readonly request: SearchCompendiumRequest
  ) {
    super();
  }
}
