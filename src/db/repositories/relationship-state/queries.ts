import type { GameDb } from '../../database.js';
import type { RelationshipStateRow } from './rows.js';

type PreparedStatement = ReturnType<GameDb['prepare']>;

/** Single-row lookups the repository prepares once, when it is created. */
export type RelationshipStateLookups = {
  selectById: PreparedStatement;
  selectByNaturalKey: PreparedStatement;
};

export function prepareRelationshipStateLookups(db: GameDb): RelationshipStateLookups {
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

  return { selectById, selectByNaturalKey };
}

export function getRelationshipState(lookups: RelationshipStateLookups, id: string) {
  const row = lookups.selectById.get(id) as RelationshipStateRow | undefined;

  return row ?? null;
}

export function listRelationshipStatesByCampaign(db: GameDb, campaignId: string) {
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
}
