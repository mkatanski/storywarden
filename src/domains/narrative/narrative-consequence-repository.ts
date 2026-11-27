import { z } from 'zod';
import { visibilitySchema, type Visibility } from '#shared/visibility.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import type { NarrativePromotion } from './relationship-state-repository.js';
import { narrativePromotionSchema } from './relationship-state-repository/rows.js';

const narrativeConsequenceRowSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  kind: z.string(),
  subjectRefKind: z.string().nullable(),
  subjectRefId: z.string().nullable(),
  targetRefKind: z.string().nullable(),
  targetRefId: z.string().nullable(),
  scope: z.enum(['scene', 'session', 'campaign']),
  summary: z.string(),
  detailJson: z.string(),
  visibility: visibilitySchema,
  promotion: narrativePromotionSchema,
  status: z.enum(['active', 'resolved', 'superseded', 'retired']),
  createdAt: z.string(),
  updatedAt: z.string()
});

export type NarrativeConsequenceRow = z.infer<typeof narrativeConsequenceRowSchema>;

export type CreateNarrativeConsequenceInput = {
  id: string;
  campaignId: string;
  kind: string;
  subjectRefKind?: string | null;
  subjectRefId?: string | null;
  targetRefKind?: string | null;
  targetRefId?: string | null;
  scope: 'scene' | 'session' | 'campaign';
  summary: string;
  detailJson: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'active' | 'resolved' | 'superseded' | 'retired';
};

/** The consequences recorded in every campaign, each with its subject, target and scope. */
export interface NarrativeConsequenceRepository {
  create(input: CreateNarrativeConsequenceInput): void;
  get(id: string): NarrativeConsequenceRow | null;
  /** Most recently updated first, then by id, descending. */
  listByCampaign(campaignId: string): NarrativeConsequenceRow[];
  updatePromotion(id: string, promotion: NarrativePromotion): void;
  updateStatus(id: string, status: 'active' | 'resolved' | 'superseded' | 'retired'): void;
}

export class SqliteNarrativeConsequenceRepository implements NarrativeConsequenceRepository {
  private readonly selectById: RowQuery<NarrativeConsequenceRow>;
  private readonly selectByCampaign: RowQuery<NarrativeConsequenceRow>;

  constructor(private readonly db: GameDb) {
    this.selectById = prepareRowQuery(db, {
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
    this.selectByCampaign = prepareRowQuery(db, {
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

  create(input: CreateNarrativeConsequenceInput): void {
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

  get(id: string): NarrativeConsequenceRow | null {
    return this.selectById.get(id) ?? null;
  }

  listByCampaign(campaignId: string): NarrativeConsequenceRow[] {
    return this.selectByCampaign.all(campaignId);
  }

  updatePromotion(id: string, promotion: NarrativePromotion): void {
    this.db
      .prepare(
        `UPDATE narrative_consequences
         SET promotion = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(promotion, id);
  }

  updateStatus(id: string, status: 'active' | 'resolved' | 'superseded' | 'retired'): void {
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

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createNarrativeConsequenceRepository(db: GameDb): NarrativeConsequenceRepository {
  return new SqliteNarrativeConsequenceRepository(db);
}
