import type { RelationshipState } from '../../domain/relationship-state';
import type { RelationshipStateRow } from '../../domain/relationship-state.types';

/** A relationship's natural key in its campaign: its kind and its endpoints, in stored order. */
export type RelationshipNaturalKey = {
  campaignId: string;
  kind: string;
  source: { kind: string; id: string };
  target: { kind: string; id: string };
};

/**
 * The relationships between narrative refs of every campaign. At most one relationship per natural
 * key (campaign, kind, and the source and target refs) is active; the retired and superseded ones
 * with that key stay stored for the audit.
 */
export abstract class RelationshipStateRepository {
  abstract get(id: string): RelationshipStateRow | null;
  /** Most recently updated first, then by id, descending. */
  abstract listByCampaign(campaignId: string): RelationshipStateRow[];
  abstract load(id: string): RelationshipState | null;
  /** The active relationship with the natural key, if there is one. */
  abstract loadActiveByNaturalKey(key: RelationshipNaturalKey): RelationshipState | null;
  /** Stores a relationship just created. Its natural key must have no active relationship. */
  abstract add(relationship: RelationshipState): void;
  /** Stores the summary, promotion, status and values of a stored relationship. */
  abstract save(relationship: RelationshipState): void;
}
