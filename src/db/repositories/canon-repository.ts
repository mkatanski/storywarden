import { randomUUID } from 'node:crypto';
import type { GameDb } from '../database.js';

export function createCanonRepository(db: GameDb) {
  return {
    promote(input: {
      campaignId: string;
      kind: string;
      title: string;
      body: string;
    }) {
      const id = randomUUID();

      db.prepare(
        'INSERT INTO canon_entries (id, campaign_id, kind, title, body) VALUES (?, ?, ?, ?, ?)'
      ).run(id, input.campaignId, input.kind, input.title, input.body);

      return id;
    },
    listByCampaign(campaignId: string) {
      return db
        .prepare(
          `SELECT id, campaign_id AS campaignId, kind, title, body
           FROM canon_entries
           WHERE campaign_id = ?
           ORDER BY created_at, id`
        )
        .all(campaignId) as Array<{
        id: string;
        campaignId: string;
        kind: string;
        title: string;
        body: string;
      }>;
    }
  };
}
