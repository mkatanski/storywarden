import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { RulesSectionResult } from '../../domain/rules-lookup.types';
import { RulesRepository } from '../ports/rules.repository';
import { RulesSystemSource } from '../ports/rules-system-source.port';
import { pinnedRulesPackId } from '../rules-pack';
import { SearchRulesQuery } from './search-rules.query';

/** Searches the pinned pack only, the one a session's rules lookups read. */
@QueryHandler(SearchRulesQuery)
export class SearchRulesHandler implements IQueryHandler<SearchRulesQuery> {
  constructor(
    private readonly rules: RulesRepository,
    private readonly systems: RulesSystemSource
  ) {}

  execute({ campaign, term }: SearchRulesQuery): Promise<RulesSectionResult[]> {
    return promiseTry(() =>
      this.rules.search({ packId: pinnedRulesPackId(this.systems, campaign), term })
    );
  }
}
