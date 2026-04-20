import type { Visibility } from '../../audit/types.js';
import type { GameDb } from '../database.js';
import type { NarrativePromotion } from './relationship-state-repository.js';

export type NarrativeThreadRow = {
  id: string;
  campaignId: string;
  kind: string;
  title: string;
  subjectRefKind: string | null;
  subjectRefId: string | null;
  targetRefKind: string | null;
  targetRefId: string | null;
  summary: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
  createdAt: string;
  updatedAt: string;
};

export function createNarrativeThreadRepository(db: GameDb) {
  return {
    create(input: {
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
    }) {
      db.prepare(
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
      ).run(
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
    },
    get(id: string) {
      const row = db
        .prepare(
          `SELECT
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
        )
        .get(id) as NarrativeThreadRow | undefined;

      return row ?? null;
    },
    listByCampaign(campaignId: string) {
      return db
        .prepare(
          `SELECT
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
        )
        .all(campaignId) as NarrativeThreadRow[];
    },
    update(input: {
      id: string;
      title: string;
      summary: string;
      status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded';
    }) {
      db.prepare(
        `UPDATE narrative_threads
         SET title = ?,
             summary = ?,
             status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(input.title, input.summary, input.status, input.id);
    },
    updatePromotion(id: string, promotion: NarrativePromotion) {
      db.prepare(
        `UPDATE narrative_threads
         SET promotion = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(promotion, id);
    },
    updateStatus(id: string, status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded') {
      db.prepare(
        `UPDATE narrative_threads
         SET status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(status, id);
    }
  };
}
