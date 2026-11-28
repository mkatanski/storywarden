import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { RelatedRecordResult, GetRelatedRequest } from '../../domain/rules-lookup.types';

/**
 * The records related to the ref the request names, each with its relationship, in the rules pack
 * of the module the campaign is pinned to.
 */
export class GetRelatedRecordsQuery extends Query<RelatedRecordResult[]> {
  constructor(
    readonly campaign: CampaignContext,
    readonly request: GetRelatedRequest
  ) {
    super();
  }
}
