import { z } from 'zod';
import { visibilitySchema, type Visibility } from '#shared/visibility.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import type { NarrativePromotion } from './relationship-state-repository.js';
import { narrativePromotionSchema } from './relationship-state-repository/rows.js';

const narrativeThreadRowSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  kind: z.string(),
  title: z.string(),
  subjectRefKind: z.string().nullable(),
  subjectRefId: z.string().nullable(),
  targetRefKind: z.string().nullable(),
  targetRefId: z.string().nullable(),
  summary: z.string(),
  visibility: visibilitySchema,
  promotion: narrativePromotionSchema,
  status: z.enum(['open', 'advanced', 'resolved', 'closed', 'superseded']),
  createdAt: z.string(),
  updatedAt: z.string()
});

export type NarrativeThreadRow = z.infer<typeof narrativeThreadRowSchema>;

export type CreateNarrativeThreadInput = {
  id: string;
  campaignId: string;
  kind: string;
  title: string;
  subjectRefKind?: string | null;
  subjectRefId?: string | null;
  targetRefKind?: string | null;
  targetRefId?: string | null;
  summary: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
};

export type UpdateNarrativeThreadInput = {
  id: string;
  title: string;
  summary: string;
  status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
};

/** The story threads of every campaign, each with its subject and target refs. */
export interface NarrativeThreadRepository {
  create(input: CreateNarrativeThreadInput): void;
  get(id: string): NarrativeThreadRow | null;
  /** Most recently updated first, then by id, descending. */
  listByCampaign(campaignId: string): NarrativeThreadRow[];
  /** Sets the thread's title, summary and status. */
  update(input: UpdateNarrativeThreadInput): void;
  updatePromotion(id: string, promotion: NarrativePromotion): void;
  updateStatus(
    id: string,
    status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded'
  ): void;
}

export class SqliteNarrativeThreadRepository implements NarrativeThreadRepository {
  private readonly selectById: RowQuery<NarrativeThreadRow>;
  private readonly selectByCampaign: RowQuery<NarrativeThreadRow>;

  constructor(private readonly db: GameDb) {
    this.selectById = prepareRowQuery(db, {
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
    this.selectByCampaign = prepareRowQuery(db, {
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

  create(input: CreateNarrativeThreadInput): void {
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

  get(id: string): NarrativeThreadRow | null {
    return this.selectById.get(id) ?? null;
  }

  listByCampaign(campaignId: string): NarrativeThreadRow[] {
    return this.selectByCampaign.all(campaignId);
  }

  update(input: UpdateNarrativeThreadInput): void {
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

  updatePromotion(id: string, promotion: NarrativePromotion): void {
    this.db
      .prepare(
        `UPDATE narrative_threads
         SET promotion = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(promotion, id);
  }

  updateStatus(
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

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createNarrativeThreadRepository(db: GameDb): NarrativeThreadRepository {
  return new SqliteNarrativeThreadRepository(db);
}
