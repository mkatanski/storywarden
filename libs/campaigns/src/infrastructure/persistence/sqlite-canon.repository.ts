import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  GameDatabase,
  prepareRowQuery,
  type GameDb,
  type RowQuery
} from '@storywarden/core/database';
import { canonEntrySchema, type CanonEntry } from '../../domain/canon.types';
import {
  CanonRepository,
  type PromoteCanonEntryInput
} from '../../application/ports/canon.repository';

/** The canon entries in the `canon_entries` table, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteCanonRepository extends CanonRepository {
  private readonly db: GameDb;
  private readonly selectByCampaign: RowQuery<CanonEntry>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectByCampaign = prepareRowQuery(this.db, {
      label: 'canon entry',
      row: canonEntrySchema,
      sql: `SELECT id, campaign_id AS campaignId, kind, title, body
           FROM canon_entries
           WHERE campaign_id = ?
           ORDER BY created_at, id`
    });
  }

  override promote(input: PromoteCanonEntryInput): string {
    const id = randomUUID();

    this.db
      .prepare(
        'INSERT INTO canon_entries (id, campaign_id, kind, title, body) VALUES (?, ?, ?, ?, ?)'
      )
      .run(id, input.campaignId, input.kind, input.title, input.body);

    return id;
  }

  override listByCampaign(campaignId: string): CanonEntry[] {
    return this.selectByCampaign.all(campaignId);
  }
}
