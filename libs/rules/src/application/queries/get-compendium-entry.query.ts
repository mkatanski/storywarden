import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CompendiumRecord, CompendiumLookupRequest } from '../../domain/rules-lookup.types';

/**
 * The compendium record the request names, by exact id, then name, then alias, in the rules pack
 * of the module the campaign is pinned to; null when the pack has none.
 */
export class GetCompendiumEntryQuery extends Query<CompendiumRecord | null> {
  constructor(
    readonly campaign: CampaignContext,
    readonly request: CompendiumLookupRequest
  ) {
    super();
  }
}
