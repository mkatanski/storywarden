import type {
  PolicyVersionRow,
  PolicyVersionStatus
} from '../../domain/policy/policy-version.types';

/** Input of `PolicyVersionRepository.upsert`. */
export type UpsertPolicyVersionInput = {
  campaignId: string;
  version: number;
  status: PolicyVersionStatus;
  activatedAt?: string;
};

/** Input of `PolicyVersionRepository.activate`. */
export type ActivatePolicyVersionInput = {
  campaignId: string;
  version: number;
  activatedAt: string;
};

/**
 * The lifecycle of each campaign's policy versions: draft, active or superseded. At most one
 * version of a campaign is active, and `campaigns.active_policy_version` points at it.
 */
export abstract class PolicyVersionRepository {
  /**
   * An active row supersedes the others and points the campaign at it. A draft or superseded
   * row may not demote the campaign's active version.
   */
  abstract upsert(input: UpsertPolicyVersionInput): void;
  /** Activates an existing version and supersedes the others. */
  abstract activate(input: ActivatePolicyVersionInput): void;
  /** Oldest version first. */
  abstract listByCampaign(campaignId: string): PolicyVersionRow[];
}
