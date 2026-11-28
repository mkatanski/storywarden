import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  checkpoints,
  DrizzleDatabase,
  parseJsonColumn,
  runStatement,
  selectRow,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import { checkpointSummarySchema, type CheckpointSummary } from '../../domain/checkpoint.types';
import { CheckpointRepository } from '../../application/ports/checkpoint.repository';

const snapshotRow = { label: 'checkpoint snapshot', row: z.object({ snapshotJson: z.string() }) };
const checkpointRow = { label: 'checkpoint', row: checkpointSummarySchema };
// Snapshots are whatever the caller saved; the scene tools check their shape when they load one.
const snapshotSchema = z.unknown();

/** The checkpoints in the `checkpoints` table, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleCheckpointRepository extends CheckpointRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override save(label: string, snapshot: unknown): string {
    const id = randomUUID();

    runStatement(
      this.db.insert(checkpoints).values({ id, label, snapshotJson: JSON.stringify(snapshot) })
    );

    return id;
  }

  override load(id: string): unknown {
    const row = selectRow(
      this.db
        .select({ snapshotJson: checkpoints.snapshotJson })
        .from(checkpoints)
        .where(eq(checkpoints.id, id)),
      snapshotRow
    );

    return row
      ? parseJsonColumn(snapshotSchema, row.snapshotJson, {
          column: 'snapshot_json',
          owner: `checkpoint ${id}`
        })
      : null;
  }

  override listRecent(limit = 20): CheckpointSummary[] {
    return selectRows(
      this.db
        .select({ id: checkpoints.id, label: checkpoints.label })
        .from(checkpoints)
        .orderBy(desc(checkpoints.createdAt), desc(sql`rowid`))
        .limit(limit),
      checkpointRow
    );
  }
}
