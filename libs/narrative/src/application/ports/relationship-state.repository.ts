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
 * The relationships between narrative refs of every campaign. A relationship is unique by its
 * natural key: campaign, kind, and the source and target refs.
 */
export abstract class RelationshipStateRepository {
  abstract get(id: string): RelationshipStateRow | null;
  /** Most recently updated first, then by id, descending. */
  abstract listByCampaign(campaignId: string): RelationshipStateRow[];
  abstract load(id: string): RelationshipState | null;
  abstract loadByNaturalKey(key: RelationshipNaturalKey): RelationshipState | null;
  /**
   * Inserts the relationship, or updates the summary, visibility, promotion, status and values of
   * the one with the same natural key.
   */
  abstract save(relationship: RelationshipState): void;
}
