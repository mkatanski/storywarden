import type { Visibility } from '#domains/audit/types.js';
import type { GameDb } from '#infra/db/database.js';
import type { RelationshipStateLookups } from './queries.js';
import type { NarrativePromotion, RelationshipStateRow } from './rows.js';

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

/** Inserts or updates the relationship by its natural key, then reads the stored row back. */
export function upsertRelationshipState(
  db: GameDb,
  lookups: RelationshipStateLookups,
  input: UpsertRelationshipStateInput
): RelationshipStateRow {
  db.prepare(
    `INSERT INTO relationship_states (
           id,
           campaign_id,
           kind,
           source_ref_kind,
           source_ref_id,
           target_ref_kind,
           target_ref_id,
           summary,
           visibility,
           promotion,
           status,
           strength_value,
           rank_key
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(campaign_id, kind, source_ref_kind, source_ref_id, target_ref_kind, target_ref_id)
         DO UPDATE SET
           summary = excluded.summary,
           visibility = excluded.visibility,
           promotion = excluded.promotion,
           status = excluded.status,
           strength_value = excluded.strength_value,
           rank_key = excluded.rank_key,
           updated_at = CURRENT_TIMESTAMP`
  ).run(
    input.id,
    input.campaignId,
    input.kind,
    input.sourceRefKind,
    input.sourceRefId,
    input.targetRefKind,
    input.targetRefId,
    input.summary,
    input.visibility,
    input.promotion,
    input.status,
    input.strengthValue ?? null,
    input.rankKey ?? null
  );

  const stored = lookups.selectByNaturalKey.get(
    input.campaignId,
    input.kind,
    input.sourceRefKind,
    input.sourceRefId,
    input.targetRefKind,
    input.targetRefId
  );

  if (!stored) {
    throw new Error(`Relationship state ${input.id} was not stored`);
  }

  return stored;
}

export function updateRelationshipStatePromotion(
  db: GameDb,
  id: string,
  promotion: NarrativePromotion
) {
  db.prepare(
    `UPDATE relationship_states
         SET promotion = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
  ).run(promotion, id);
}

export function updateRelationshipStateStatus(
  db: GameDb,
  id: string,
  status: 'active' | 'retired' | 'superseded'
) {
  db.prepare(
    `UPDATE relationship_states
         SET status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
  ).run(status, id);
}
