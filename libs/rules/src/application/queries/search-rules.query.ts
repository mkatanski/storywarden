import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { RulesSectionResult } from '../../domain/rules-lookup.types';

/**
 * The rules sections that match `term`, best match first, in the rules pack of the module the
 * campaign is pinned to. Unlike `LookUpRulesCommand`, the search logs nothing.
 */
export class SearchRulesQuery extends Query<RulesSectionResult[]> {
  constructor(
    readonly campaign: CampaignContext,
    readonly term: string
  ) {
    super();
  }
}
