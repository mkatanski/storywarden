import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';

const canonEntryRowSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  kind: z.string(),
  title: z.string(),
  body: z.string()
});

export function createCanonRepository(db: GameDb) {
  const selectByCampaign = prepareRowQuery(db, {
    label: 'canon entry',
    row: canonEntryRowSchema,
    sql: `SELECT id, campaign_id AS campaignId, kind, title, body
           FROM canon_entries
           WHERE campaign_id = ?
           ORDER BY created_at, id`
  });

  return {
    promote(input: { campaignId: string; kind: string; title: string; body: string }) {
      const id = randomUUID();

      db.prepare(
        'INSERT INTO canon_entries (id, campaign_id, kind, title, body) VALUES (?, ?, ?, ?, ?)'
      ).run(id, input.campaignId, input.kind, input.title, input.body);

      return id;
    },
    listByCampaign(campaignId: string) {
      return selectByCampaign.all(campaignId);
    }
  };
}
