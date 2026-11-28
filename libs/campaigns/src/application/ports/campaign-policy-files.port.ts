import type { CampaignPolicy } from '../../domain/policy/policy.types';

/**
 * Each campaign's policy versions as YAML files in its folder of the data directory,
 * `campaigns/<campaign>/policy/policy.v<version>.yaml`. The campaign id must be a safe path
 * segment.
 */
export abstract class CampaignPolicyFiles {
  /** The policy of `version`; throws when its file is missing, invalid or holds another version. */
  abstract read(campaignId: string, version: number): CampaignPolicy;
  /** Writes the policy as the file of its version, replacing one that exists. */
  abstract write(campaignId: string, policy: CampaignPolicy): void;
}
