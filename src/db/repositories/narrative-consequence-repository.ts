import type { Visibility } from '../../audit/types.js';
import type { GameDb } from '../database.js';
import type { NarrativePromotion } from './relationship-state-repository.js';

export type NarrativeConsequenceRow = {
  id: string;
  campaignId: string;
  kind: string;
  subjectRefKind: string | null;
  subjectRefId: string | null;
  targetRefKind: string | null;
  targetRefId: string | null;
  scope: 'scene' | 'session' | 'campaign';
  summary: string;
  detailJson: string;
  visibility: Visibility;
  promotion: NarrativePromotion;
  status: 'active' | 'resolved' | 'superseded' | 'retired';
  createdAt: string;
  updatedAt: string;
};

export function createNarrativeConsequenceRepository(db: GameDb) {
  return {
    create(input: {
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
    }) {
      db.prepare(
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
      ).run(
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
    },
    get(id: string) {
      const row = db
        .prepare(
          `SELECT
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
        )
        .get(id) as NarrativeConsequenceRow | undefined;

      return row ?? null;
    },
    listByCampaign(campaignId: string) {
      return db
        .prepare(
          `SELECT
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
        )
        .all(campaignId) as NarrativeConsequenceRow[];
    },
    updatePromotion(id: string, promotion: NarrativePromotion) {
      db.prepare(
        `UPDATE narrative_consequences
         SET promotion = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(promotion, id);
    },
    updateStatus(id: string, status: 'active' | 'resolved' | 'superseded' | 'retired') {
      db.prepare(
        `UPDATE narrative_consequences
         SET status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(status, id);
    }
  };
}
