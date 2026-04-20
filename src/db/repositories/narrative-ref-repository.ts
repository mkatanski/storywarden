import type { GameDb } from '../database.js';

export type NarrativeRefRow = {
  campaignId: string;
  refKind: 'npc' | 'location';
  refId: string;
  displayName: string;
  status: 'active' | 'retired';
  metadataJson: string;
  createdAt: string;
  updatedAt: string;
};

export function createNarrativeRefRepository(db: GameDb) {
  return {
    upsert(input: {
      campaignId: string;
      refKind: 'npc' | 'location';
      refId: string;
      displayName: string;
      status: 'active' | 'retired';
      metadataJson: string;
    }) {
      db.prepare(
        `INSERT INTO campaign_narrative_refs (
           campaign_id,
           ref_kind,
           ref_id,
           display_name,
           status,
           metadata_json
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(campaign_id, ref_kind, ref_id) DO UPDATE SET
           display_name = excluded.display_name,
           status = excluded.status,
           metadata_json = excluded.metadata_json,
           updated_at = CURRENT_TIMESTAMP`
      ).run(
        input.campaignId,
        input.refKind,
        input.refId,
        input.displayName,
        input.status,
        input.metadataJson
      );
    },
    get(campaignId: string, refKind: 'npc' | 'location', refId: string) {
      const row = db
        .prepare(
          `SELECT
             campaign_id AS campaignId,
             ref_kind AS refKind,
             ref_id AS refId,
             display_name AS displayName,
             status,
             metadata_json AS metadataJson,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM campaign_narrative_refs
           WHERE campaign_id = ? AND ref_kind = ? AND ref_id = ?`
        )
        .get(campaignId, refKind, refId) as NarrativeRefRow | undefined;

      return row ?? null;
    },
    listByCampaign(campaignId: string) {
      return db
        .prepare(
          `SELECT
             campaign_id AS campaignId,
             ref_kind AS refKind,
             ref_id AS refId,
             display_name AS displayName,
             status,
             metadata_json AS metadataJson,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM campaign_narrative_refs
           WHERE campaign_id = ?
           ORDER BY ref_kind, ref_id`
        )
        .all(campaignId) as NarrativeRefRow[];
    },
    updateStatus(input: {
      campaignId: string;
      refKind: 'npc' | 'location';
      refId: string;
      status: 'active' | 'retired';
    }) {
      db.prepare(
        `UPDATE campaign_narrative_refs
         SET status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE campaign_id = ? AND ref_kind = ? AND ref_id = ?`
      ).run(input.status, input.campaignId, input.refKind, input.refId);
    }
  };
}
