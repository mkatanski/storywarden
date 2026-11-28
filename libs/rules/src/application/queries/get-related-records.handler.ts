import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { RelatedRecordResult } from '../../domain/rules-lookup.types';
import { RulesRepository } from '../ports/rules.repository';
import { RulesSystemSource } from '../ports/rules-system-source.port';
import { pinnedRulesPackId } from '../rules-pack';
import { GetRelatedRecordsQuery } from './get-related-records.query';

/**
 * Follows the relationships of the pinned pack only. The pinned pack id is set after the request,
 * so a request that carries a `packId` of its own cannot override it.
 */
@QueryHandler(GetRelatedRecordsQuery)
export class GetRelatedRecordsHandler implements IQueryHandler<GetRelatedRecordsQuery> {
  constructor(
    private readonly rules: RulesRepository,
    private readonly systems: RulesSystemSource
  ) {}

  execute({ campaign, request }: GetRelatedRecordsQuery): Promise<RelatedRecordResult[]> {
    return promiseTry(() =>
      this.rules.getRelated({ ...request, packId: pinnedRulesPackId(this.systems, campaign) })
    );
  }
}
