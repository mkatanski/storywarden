import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import {
  canonEntries,
  DrizzleDatabase,
  runStatement,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import { canonEntrySchema, type CanonEntry } from '../../domain/canon.types';
import {
  CanonRepository,
  type PromoteCanonEntryInput
} from '../../application/ports/canon.repository';

const canonEntryRow = { label: 'canon entry', row: canonEntrySchema };

/**
 * The canon entries in the `canon_entries` table, on the Drizzle client `DatabaseModule`
 * provides.
 */
@Injectable()
export class DrizzleCanonRepository extends CanonRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override promote(input: PromoteCanonEntryInput): string {
    const id = randomUUID();

    runStatement(
      this.db.insert(canonEntries).values({
        id,
        campaignId: input.campaignId,
        kind: input.kind,
        title: input.title,
        body: input.body
      })
    );

    return id;
  }

  override listByCampaign(campaignId: string): CanonEntry[] {
    return selectRows(
      this.db
        .select({
          id: canonEntries.id,
          campaignId: canonEntries.campaignId,
          kind: canonEntries.kind,
          title: canonEntries.title,
          body: canonEntries.body
        })
        .from(canonEntries)
        .where(eq(canonEntries.campaignId, campaignId))
        .orderBy(canonEntries.createdAt, canonEntries.id),
      canonEntryRow
    );
  }
}
