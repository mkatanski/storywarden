import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';

const narrativeRefRowSchema = z.object({
  campaignId: z.string(),
  refKind: z.enum(['npc', 'location']),
  refId: z.string(),
  displayName: z.string(),
  status: z.enum(['active', 'retired']),
  metadataJson: z.string(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export type NarrativeRefRow = z.infer<typeof narrativeRefRowSchema>;

export function createNarrativeRefRepository(db: GameDb) {
  const selectOne = prepareRowQuery(db, {
    label: 'narrative ref',
    row: narrativeRefRowSchema,
    sql: `SELECT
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
  });
  const selectByCampaign = prepareRowQuery(db, {
    label: 'narrative ref',
    row: narrativeRefRowSchema,
    sql: `SELECT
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
  });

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
      return selectOne.get(campaignId, refKind, refId) ?? null;
    },
    listByCampaign(campaignId: string) {
      return selectByCampaign.all(campaignId);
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
