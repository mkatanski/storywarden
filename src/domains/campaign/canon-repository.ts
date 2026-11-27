import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const canonEntryRowSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  kind: z.string(),
  title: z.string(),
  body: z.string()
});

/** A `canon_entries` row, as `listByCampaign` returns it. */
export type CanonEntry = z.infer<typeof canonEntryRowSchema>;

export type PromoteCanonEntryInput = {
  campaignId: string;
  kind: string;
  title: string;
  body: string;
};

/** Each campaign's canon entries, such as a promoted campaign draft. */
export interface CanonRepository {
  /** Adds a canon entry under a new id, and returns the id. */
  promote(input: PromoteCanonEntryInput): string;
  /** Oldest first. */
  listByCampaign(campaignId: string): CanonEntry[];
}

export class SqliteCanonRepository implements CanonRepository {
  private readonly selectByCampaign: RowQuery<CanonEntry>;

  constructor(private readonly db: GameDb) {
    this.selectByCampaign = prepareRowQuery(db, {
      label: 'canon entry',
      row: canonEntryRowSchema,
      sql: `SELECT id, campaign_id AS campaignId, kind, title, body
           FROM canon_entries
           WHERE campaign_id = ?
           ORDER BY created_at, id`
    });
  }

  promote(input: PromoteCanonEntryInput): string {
    const id = randomUUID();

    this.db
      .prepare(
        'INSERT INTO canon_entries (id, campaign_id, kind, title, body) VALUES (?, ?, ?, ?, ?)'
      )
      .run(id, input.campaignId, input.kind, input.title, input.body);

    return id;
  }

  listByCampaign(campaignId: string): CanonEntry[] {
    return this.selectByCampaign.all(campaignId);
  }
}

/** Migration wrapper for SW-65: tests still call it. Removed with the other `createX` wrappers. */
export function createCanonRepository(db: GameDb): CanonRepository {
  return new SqliteCanonRepository(db);
}
