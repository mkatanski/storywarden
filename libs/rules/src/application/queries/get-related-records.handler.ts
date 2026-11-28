import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { RelatedRecordResult } from '../../domain/rules-lookup.types';
import { RulesRepository } from '../ports/rules.repository';
import { RulesSystemSource } from '../ports/rules-system-source.port';
import { pinnedRulesPackId } from '../rules-pack';
import { GetRelatedRecordsQuery } from './get-related-records.query';

/** Follows the relationships of the pinned pack only. */
@QueryHandler(GetRelatedRecordsQuery)
export class GetRelatedRecordsHandler implements IQueryHandler<GetRelatedRecordsQuery> {
  constructor(
    private readonly rules: RulesRepository,
    private readonly systems: RulesSystemSource
  ) {}

  execute({ campaign, request }: GetRelatedRecordsQuery): Promise<RelatedRecordResult[]> {
    return promiseTry(() =>
      this.rules.getRelated({ packId: pinnedRulesPackId(this.systems, campaign), ...request })
    );
  }
}
