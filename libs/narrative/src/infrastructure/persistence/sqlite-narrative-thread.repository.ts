import { Injectable } from '@nestjs/common';
import {
  GameDatabase,
  prepareRowQuery,
  type GameDb,
  type RowQuery
} from '@storywarden/core/database';
import {
  narrativeThreadRowSchema,
  type NarrativeThreadRow
} from '../../domain/narrative-thread.types';
import type { NarrativePromotion } from '../../domain/relationship-state.types';
import {
  NarrativeThreadRepository,
  type CreateNarrativeThreadInput,
  type UpdateNarrativeThreadInput
} from '../../application/ports/narrative-thread.repository';

/** The threads in the `narrative_threads` table, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteNarrativeThreadRepository extends NarrativeThreadRepository {
  private readonly db: GameDb;
  private readonly selectById: RowQuery<NarrativeThreadRow>;
  private readonly selectByCampaign: RowQuery<NarrativeThreadRow>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectById = prepareRowQuery(this.db, {
      label: 'narrative thread',
      row: narrativeThreadRowSchema,
      sql: `SELECT
             id,
             campaign_id AS campaignId,
             kind,
             title,
             subject_ref_kind AS subjectRefKind,
             subject_ref_id AS subjectRefId,
             target_ref_kind AS targetRefKind,
             target_ref_id AS targetRefId,
             summary,
             visibility,
             promotion,
             status,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM narrative_threads
           WHERE id = ?`
    });
    this.selectByCampaign = prepareRowQuery(this.db, {
      label: 'narrative thread',
      row: narrativeThreadRowSchema,
      sql: `SELECT
             id,
             campaign_id AS campaignId,
             kind,
             title,
             subject_ref_kind AS subjectRefKind,
             subject_ref_id AS subjectRefId,
             target_ref_kind AS targetRefKind,
             target_ref_id AS targetRefId,
             summary,
             visibility,
             promotion,
             status,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM narrative_threads
           WHERE campaign_id = ?
           ORDER BY updated_at DESC, id DESC`
    });
  }

  override create(input: CreateNarrativeThreadInput): void {
    this.db
      .prepare(
        `INSERT INTO narrative_threads (
           id,
           campaign_id,
           kind,
           title,
           subject_ref_kind,
           subject_ref_id,
           target_ref_kind,
           target_ref_id,
           summary,
           visibility,
           promotion,
           status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.id,
        input.campaignId,
        input.kind,
        input.title,
        input.subjectRefKind ?? null,
        input.subjectRefId ?? null,
        input.targetRefKind ?? null,
        input.targetRefId ?? null,
        input.summary,
        input.visibility,
        input.promotion,
        input.status
      );
  }

  override get(id: string): NarrativeThreadRow | null {
    return this.selectById.get(id) ?? null;
  }

  override listByCampaign(campaignId: string): NarrativeThreadRow[] {
    return this.selectByCampaign.all(campaignId);
  }

  override update(input: UpdateNarrativeThreadInput): void {
    this.db
      .prepare(
        `UPDATE narrative_threads
         SET title = ?,
             summary = ?,
             status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(input.title, input.summary, input.status, input.id);
  }

  override updatePromotion(id: string, promotion: NarrativePromotion): void {
    this.db
      .prepare(
        `UPDATE narrative_threads
         SET promotion = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(promotion, id);
  }

  override updateStatus(
    id: string,
    status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded'
  ): void {
    this.db
      .prepare(
        `UPDATE narrative_threads
         SET status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(status, id);
  }
}
