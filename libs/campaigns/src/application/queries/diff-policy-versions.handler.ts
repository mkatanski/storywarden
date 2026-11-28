import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { diffPolicies, type PolicyDiffEntry } from '../../domain/policy/policy-diff';
import { CampaignPolicyFiles } from '../ports/campaign-policy-files.port';
import { DiffPolicyVersionsQuery } from './diff-policy-versions.query';

/** Reads both versions' policy files and diffs them. */
@QueryHandler(DiffPolicyVersionsQuery)
export class DiffPolicyVersionsHandler implements IQueryHandler<DiffPolicyVersionsQuery> {
  constructor(private readonly files: CampaignPolicyFiles) {}

  execute({
    campaign,
    fromVersion,
    toVersion
  }: DiffPolicyVersionsQuery): Promise<PolicyDiffEntry[]> {
    return promiseTry(() =>
      diffPolicies(
        this.files.read(campaign.campaignId, fromVersion),
        this.files.read(campaign.campaignId, toVersion)
      )
    );
  }
}
