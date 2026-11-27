import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import { relationshipStateRowSchema, type RelationshipStateRow } from './rows.js';

/** Relationship reads the repository prepares once, when it is created. */
export type RelationshipStateLookups = {
  selectById: RowQuery<RelationshipStateRow>;
  selectByNaturalKey: RowQuery<RelationshipStateRow>;
  selectByCampaign: RowQuery<RelationshipStateRow>;
};

export function prepareRelationshipStateLookups(db: GameDb): RelationshipStateLookups {
  const selectById = prepareRowQuery(db, {
    label: 'relationship state',
    row: relationshipStateRowSchema,
    sql: `SELECT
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
  });

  const selectByNaturalKey = prepareRowQuery(db, {
    label: 'relationship state',
    row: relationshipStateRowSchema,
    sql: `SELECT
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
  });

  const selectByCampaign = prepareRowQuery(db, {
    label: 'relationship state',
    row: relationshipStateRowSchema,
    sql: `SELECT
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
  });

  return { selectById, selectByNaturalKey, selectByCampaign };
}

export function getRelationshipState(lookups: RelationshipStateLookups, id: string) {
  return lookups.selectById.get(id) ?? null;
}

export function listRelationshipStatesByCampaign(
  lookups: RelationshipStateLookups,
  campaignId: string
) {
  return lookups.selectByCampaign.all(campaignId);
}
