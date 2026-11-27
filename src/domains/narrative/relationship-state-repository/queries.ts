import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import { relationshipStateRowSchema, type RelationshipStateRow } from './rows.js';

/** Relationship reads, prepared once, when the repository is created. */
export class RelationshipStateQueries {
  private readonly selectById: RowQuery<RelationshipStateRow>;
  private readonly selectByCampaign: RowQuery<RelationshipStateRow>;

  constructor(db: GameDb) {
    this.selectById = prepareRowQuery(db, {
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

    this.selectByCampaign = prepareRowQuery(db, {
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
  }

  get(id: string): RelationshipStateRow | null {
    return this.selectById.get(id) ?? null;
  }

  listByCampaign(campaignId: string): RelationshipStateRow[] {
    return this.selectByCampaign.all(campaignId);
  }
}
