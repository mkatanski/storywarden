import type { Campaign } from '../../domain/campaign';
import type { CampaignRecord } from '../../domain/campaign.types';
import type { PlayMode } from '../../domain/play-mode.types';

/**
 * Input of `CampaignRepository.ensure` and `create`; the locale and active version have defaults,
 * and `create` picks a new id when the input has none.
 */
export type CampaignInput = {
  id?: string;
  name: string;
  playMode: PlayMode;
  systemModuleId: string;
  systemModuleVersion: string;
  locale?: string;
  activePolicyVersion?: number;
};

/** Input of `CampaignRepository.setActivePolicy`. */
export type SetActivePolicyInput = { id: string; activePolicyVersion: number; locale: string };

/**
 * The campaigns, each pinned to one system module version, with the policy version that is
 * active for it. Adding a campaign also seeds the lifecycle row of its active policy version, in
 * the same transaction.
 */
export abstract class CampaignRepository {
  /** Adds the campaign unless its id already exists, and returns the id. */
  abstract ensure(input: CampaignInput): string;
  /** Adds a campaign under the input's id, or a new one, and returns the id; fails on a taken id. */
  abstract create(input: CampaignInput): string;
  abstract get(id: string): CampaignRecord | null;
  /** The campaign with the lifecycle of its policy versions, or `null` when there is none. */
  abstract load(id: string): Campaign | null;
  /** Newest first. */
  abstract list(): CampaignRecord[];
  /** Makes an existing policy version the active one and sets the campaign's locale. */
  abstract setActivePolicy(input: SetActivePolicyInput): void;
}
