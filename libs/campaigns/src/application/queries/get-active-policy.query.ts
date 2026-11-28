import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CampaignPolicy } from '../../domain/policy/policy.types';

/** The policy of the campaign's active policy version. */
export class GetActivePolicyQuery extends Query<CampaignPolicy> {
  constructor(readonly campaign: CampaignContext) {
    super();
  }
}
