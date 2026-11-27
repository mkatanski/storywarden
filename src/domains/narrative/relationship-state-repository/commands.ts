import type { Visibility } from '#shared/visibility.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import {
  relationshipStateRowSchema,
  type NarrativePromotion,
  type RelationshipStateRow
} from './rows.js';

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

/** Relationship writes. They open no transaction of their own. */
export class RelationshipStateCommands {
  private readonly selectByNaturalKey: RowQuery<RelationshipStateRow>;

  constructor(private readonly db: GameDb) {
    this.selectByNaturalKey = prepareRowQuery(db, {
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
  }

  /** Inserts or updates the relationship by its natural key, then reads the stored row back. */
  upsert(input: UpsertRelationshipStateInput): RelationshipStateRow {
    this.db
      .prepare(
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
      )
      .run(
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

    const stored = this.selectByNaturalKey.get(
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

  updatePromotion(id: string, promotion: NarrativePromotion): void {
    this.db
      .prepare(
        `UPDATE relationship_states
         SET promotion = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(promotion, id);
  }

  updateStatus(id: string, status: 'active' | 'retired' | 'superseded'): void {
    this.db
      .prepare(
        `UPDATE relationship_states
         SET status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(status, id);
  }
}
