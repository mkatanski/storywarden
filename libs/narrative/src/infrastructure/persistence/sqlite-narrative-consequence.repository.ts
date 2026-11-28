import { Injectable } from '@nestjs/common';
import {
  GameDatabase,
  prepareRowQuery,
  type GameDb,
  type RowQuery
} from '@storywarden/core/database';
import {
  narrativeConsequenceRowSchema,
  type NarrativeConsequenceRow
} from '../../domain/narrative-consequence.types';
import type { NarrativePromotion } from '../../domain/relationship-state.types';
import {
  NarrativeConsequenceRepository,
  type CreateNarrativeConsequenceInput
} from '../../application/ports/narrative-consequence.repository';

/** The consequences in the `narrative_consequences` table, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteNarrativeConsequenceRepository extends NarrativeConsequenceRepository {
  private readonly db: GameDb;
  private readonly selectById: RowQuery<NarrativeConsequenceRow>;
  private readonly selectByCampaign: RowQuery<NarrativeConsequenceRow>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectById = prepareRowQuery(this.db, {
      label: 'narrative consequence',
      row: narrativeConsequenceRowSchema,
      sql: `SELECT
             id,
             campaign_id AS campaignId,
             kind,
             subject_ref_kind AS subjectRefKind,
             subject_ref_id AS subjectRefId,
             target_ref_kind AS targetRefKind,
             target_ref_id AS targetRefId,
             scope,
             summary,
             detail_json AS detailJson,
             visibility,
             promotion,
             status,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM narrative_consequences
           WHERE id = ?`
    });
    this.selectByCampaign = prepareRowQuery(this.db, {
      label: 'narrative consequence',
      row: narrativeConsequenceRowSchema,
      sql: `SELECT
             id,
             campaign_id AS campaignId,
             kind,
             subject_ref_kind AS subjectRefKind,
             subject_ref_id AS subjectRefId,
             target_ref_kind AS targetRefKind,
             target_ref_id AS targetRefId,
             scope,
             summary,
             detail_json AS detailJson,
             visibility,
             promotion,
             status,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM narrative_consequences
           WHERE campaign_id = ?
           ORDER BY updated_at DESC, id DESC`
    });
  }

  override create(input: CreateNarrativeConsequenceInput): void {
    this.db
      .prepare(
        `INSERT INTO narrative_consequences (
           id,
           campaign_id,
           kind,
           subject_ref_kind,
           subject_ref_id,
           target_ref_kind,
           target_ref_id,
           scope,
           summary,
           detail_json,
           visibility,
           promotion,
           status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.id,
        input.campaignId,
        input.kind,
        input.subjectRefKind ?? null,
        input.subjectRefId ?? null,
        input.targetRefKind ?? null,
        input.targetRefId ?? null,
        input.scope,
        input.summary,
        input.detailJson,
        input.visibility,
        input.promotion,
        input.status
      );
  }

  override get(id: string): NarrativeConsequenceRow | null {
    return this.selectById.get(id) ?? null;
  }

  override listByCampaign(campaignId: string): NarrativeConsequenceRow[] {
    return this.selectByCampaign.all(campaignId);
  }

  override updatePromotion(id: string, promotion: NarrativePromotion): void {
    this.db
      .prepare(
        `UPDATE narrative_consequences
         SET promotion = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(promotion, id);
  }

  override updateStatus(
    id: string,
    status: 'active' | 'resolved' | 'superseded' | 'retired'
  ): void {
    this.db
      .prepare(
        `UPDATE narrative_consequences
         SET status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(status, id);
  }
}
