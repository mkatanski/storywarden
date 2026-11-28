import type { Visibility } from '@storywarden/shared/domain';
import type {
  NarrativePromotion,
  RelationshipStateRow
} from '../../domain/relationship-state.types';

/** Input of `RelationshipStateRepository.upsert`. */
export type UpsertRelationshipStateInput = {
  id: string;
  campaignId: string;
  kind: string;
  sourceRefKind: string;
  sourceRefId: string;
  targetRefKind: string;
  targetRefId: string;
  summary: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'active' | 'retired' | 'superseded';
  strengthValue?: number | null;
  rankKey?: string | null;
};

/**
 * The relationships between narrative refs of every campaign. A relationship is unique by its
 * natural key: campaign, kind, and the source and target refs.
 */
export abstract class RelationshipStateRepository {
  /** Inserts the relationship, or updates the one with the same natural key, and returns it. */
  abstract upsert(input: UpsertRelationshipStateInput): RelationshipStateRow;
  abstract get(id: string): RelationshipStateRow | null;
  /** Most recently updated first, then by id, descending. */
  abstract listByCampaign(campaignId: string): RelationshipStateRow[];
  abstract updatePromotion(id: string, promotion: NarrativePromotion): void;
  abstract updateStatus(id: string, status: 'active' | 'retired' | 'superseded'): void;
}
