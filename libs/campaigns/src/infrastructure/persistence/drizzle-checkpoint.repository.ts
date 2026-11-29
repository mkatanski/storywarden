import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  checkpoints,
  DrizzleDatabase,
  parseJsonColumn,
  runStatement,
  selectRow,
  type DrizzleDb
} from '@storywarden/core/database';
import type { NewCheckpoint } from '../../domain/checkpoint.types';
import { CheckpointRepository } from '../../application/ports/checkpoint.repository';

const snapshotRow = { label: 'checkpoint snapshot', row: z.object({ snapshotJson: z.string() }) };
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

  override save({ campaignId, sessionId, label, snapshot }: NewCheckpoint): string {
    const id = randomUUID();

    runStatement(
      this.db
        .insert(checkpoints)
        .values({ id, campaignId, sessionId, label, snapshotJson: JSON.stringify(snapshot) })
    );

    return id;
  }

  override load(campaignId: string, id: string): unknown {
    const row = selectRow(
      this.db
        .select({ snapshotJson: checkpoints.snapshotJson })
        .from(checkpoints)
        .where(and(eq(checkpoints.id, id), eq(checkpoints.campaignId, campaignId))),
      snapshotRow
    );

    return row
      ? parseJsonColumn(snapshotSchema, row.snapshotJson, {
          column: 'snapshot_json',
          owner: `checkpoint ${id}`
        })
      : null;
  }
}
