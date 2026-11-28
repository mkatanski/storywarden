import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { CampaignNotFoundError } from '../../domain/campaign-not-found.error';
import type { CampaignPolicy } from '../../domain/policy/policy.types';
import { CampaignPolicyFiles } from '../ports/campaign-policy-files.port';
import { CampaignRepository } from '../ports/campaign.repository';
import { GetActivePolicyQuery } from './get-active-policy.query';

/**
 * Reads the campaign's active version from its row, then that version's policy file; a missing
 * pinned policy file is an error.
 */
@QueryHandler(GetActivePolicyQuery)
export class GetActivePolicyHandler implements IQueryHandler<GetActivePolicyQuery> {
  constructor(
    private readonly campaigns: CampaignRepository,
    private readonly files: CampaignPolicyFiles
  ) {}

  execute({ campaign: { campaignId } }: GetActivePolicyQuery): Promise<CampaignPolicy> {
    return promiseTry(() => {
      const campaign = this.campaigns.get(campaignId);

      if (!campaign) {
        throw new CampaignNotFoundError(campaignId);
      }

      return this.files.read(campaignId, campaign.activePolicyVersion);
    });
  }
}
