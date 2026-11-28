import type { NarrativeRefRow } from '../../domain/narrative-ref.types';
import type { RegisteredNarrativeRef } from '../../domain/registered-narrative-ref';

/**
 * The NPCs and locations each campaign has registered as narrative refs, keyed by campaign, ref
 * kind and ref id. Characters and the campaign itself are refs too, but live in their own tables.
 */
export abstract class NarrativeRefRepository {
  abstract get(
    campaignId: string,
    refKind: 'npc' | 'location',
    refId: string
  ): NarrativeRefRow | null;
  /** Ordered by ref kind, then ref id. */
  abstract listByCampaign(campaignId: string): NarrativeRefRow[];
  abstract load(
    campaignId: string,
    refKind: 'npc' | 'location',
    refId: string
  ): RegisteredNarrativeRef | null;
  /** Inserts the ref, or updates the display name, status and metadata of the stored one. */
  abstract save(ref: RegisteredNarrativeRef): void;
}
