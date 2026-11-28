import type { NarrativeRefRow } from '../../domain/narrative-ref.types';

/** Input of `NarrativeRefRepository.upsert`. */
export type UpsertNarrativeRefInput = {
  campaignId: string;
  refKind: 'npc' | 'location';
  refId: string;
  displayName: string;
  status: 'active' | 'retired';
  metadataJson: string;
};

/** Input of `NarrativeRefRepository.updateStatus`. */
export type UpdateNarrativeRefStatusInput = {
  campaignId: string;
  refKind: 'npc' | 'location';
  refId: string;
  status: 'active' | 'retired';
};

/**
 * The NPCs and locations each campaign has registered as narrative refs, keyed by campaign, ref
 * kind and ref id. Characters and the campaign itself are refs too, but live in their own tables.
 */
export abstract class NarrativeRefRepository {
  /** Inserts the ref, or updates the display name, status and metadata of the existing one. */
  abstract upsert(input: UpsertNarrativeRefInput): void;
  abstract get(
    campaignId: string,
    refKind: 'npc' | 'location',
    refId: string
  ): NarrativeRefRow | null;
  /** Ordered by ref kind, then ref id. */
  abstract listByCampaign(campaignId: string): NarrativeRefRow[];
  abstract updateStatus(input: UpdateNarrativeRefStatusInput): void;
}
