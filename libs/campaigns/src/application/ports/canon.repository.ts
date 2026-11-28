import type { CanonEntry } from '../../domain/canon.types';

/** Input of `CanonRepository.promote`. */
export type PromoteCanonEntryInput = {
  campaignId: string;
  kind: string;
  title: string;
  body: string;
};

/** Each campaign's canon entries, such as a promoted campaign draft. */
export abstract class CanonRepository {
  /** Adds a canon entry under a new id, and returns the id. */
  abstract promote(input: PromoteCanonEntryInput): string;
  /** Oldest first. */
  abstract listByCampaign(campaignId: string): CanonEntry[];
}
