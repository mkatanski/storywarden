import type { Visibility } from '../../audit/types.js';
import type { GameDb } from '../database.js';

export type NarrativePromotion = 'none' | 'gm_context' | 'mechanical_candidate';

export type RelationshipStateRow = {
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
  strengthValue: number | null;
  rankKey: string | null;
  createdAt: string;
  updatedAt: string;
};

export function createRelationshipStateRepository(db: GameDb) {
  const selectById = db.prepare(
    `SELECT
       id,
       campaign_id AS campaignId,
       kind,
       source_ref_kind AS sourceRefKind,
       source_ref_id AS sourceRefId,
       target_ref_kind AS targetRefKind,
       target_ref_id AS targetRefId,
       summary,
       visibility,
       promotion,
       status,
       strength_value AS strengthValue,
       rank_key AS rankKey,
       created_at AS createdAt,
       updated_at AS updatedAt
     FROM relationship_states
     WHERE id = ?`
  );

  const selectByNaturalKey = db.prepare(
    `SELECT
       id,
       campaign_id AS campaignId,
       kind,
       source_ref_kind AS sourceRefKind,
       source_ref_id AS sourceRefId,
       target_ref_kind AS targetRefKind,
       target_ref_id AS targetRefId,
       summary,
       visibility,
       promotion,
       status,
       strength_value AS strengthValue,
       rank_key AS rankKey,
       created_at AS createdAt,
       updated_at AS updatedAt
     FROM relationship_states
     WHERE campaign_id = ?
       AND kind = ?
       AND source_ref_kind = ?
       AND source_ref_id = ?
       AND target_ref_kind = ?
       AND target_ref_id = ?`
  );

  return {
    upsert(input: {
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
    }) {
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

      return selectByNaturalKey.get(
        input.campaignId,
        input.kind,
        input.sourceRefKind,
        input.sourceRefId,
        input.targetRefKind,
        input.targetRefId
      ) as RelationshipStateRow;
    },
    get(id: string) {
      const row = selectById.get(id) as RelationshipStateRow | undefined;

      return row ?? null;
    },
    listByCampaign(campaignId: string) {
      return db
        .prepare(
          `SELECT
             id,
             campaign_id AS campaignId,
             kind,
             source_ref_kind AS sourceRefKind,
             source_ref_id AS sourceRefId,
             target_ref_kind AS targetRefKind,
             target_ref_id AS targetRefId,
             summary,
             visibility,
             promotion,
             status,
             strength_value AS strengthValue,
             rank_key AS rankKey,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM relationship_states
           WHERE campaign_id = ?
           ORDER BY updated_at DESC, id DESC`
        )
        .all(campaignId) as RelationshipStateRow[];
    },
    updatePromotion(id: string, promotion: NarrativePromotion) {
      db.prepare(
        `UPDATE relationship_states
         SET promotion = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(promotion, id);
    },
    updateStatus(id: string, status: 'active' | 'retired' | 'superseded') {
      db.prepare(
        `UPDATE relationship_states
         SET status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(status, id);
    }
  };
}
