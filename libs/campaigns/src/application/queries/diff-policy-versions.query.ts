import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { PolicyDiffEntry } from '../../domain/policy/policy-diff';

/** What changed from one policy version of the campaign to another, path by path. */
export class DiffPolicyVersionsQuery extends Query<PolicyDiffEntry[]> {
  constructor(
    readonly campaign: CampaignContext,
    readonly fromVersion: number,
    readonly toVersion: number
  ) {
    super();
  }
}
