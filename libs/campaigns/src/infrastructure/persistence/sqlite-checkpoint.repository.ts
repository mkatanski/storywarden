import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  GameDatabase,
  parseJsonColumn,
  prepareRowQuery,
  type GameDb,
  type RowQuery
} from '@storywarden/core/database';
import { checkpointSummarySchema, type CheckpointSummary } from '../../domain/checkpoint.types';
import { CheckpointRepository } from '../../application/ports/checkpoint.repository';

const snapshotRowSchema = z.object({ snapshotJson: z.string() });
// Snapshots are whatever the caller saved; the scene tools check their shape when they load one.
const snapshotSchema = z.unknown();

type SnapshotRow = z.infer<typeof snapshotRowSchema>;

/** The checkpoints in the `checkpoints` table, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteCheckpointRepository extends CheckpointRepository {
  private readonly db: GameDb;
  private readonly selectSnapshot: RowQuery<SnapshotRow>;
  private readonly selectRecent: RowQuery<CheckpointSummary>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectSnapshot = prepareRowQuery(this.db, {
      label: 'checkpoint snapshot',
      row: snapshotRowSchema,
      sql: 'SELECT snapshot_json AS snapshotJson FROM checkpoints WHERE id = ?'
    });
    this.selectRecent = prepareRowQuery(this.db, {
      label: 'checkpoint',
      row: checkpointSummarySchema,
      sql: `SELECT id, label
           FROM checkpoints
           ORDER BY created_at DESC, rowid DESC
           LIMIT ?`
    });
  }

  override save(label: string, snapshot: unknown): string {
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO checkpoints (id, label, snapshot_json) VALUES (?, ?, ?)')
      .run(id, label, JSON.stringify(snapshot));
    return id;
  }

  override load(id: string): unknown {
    const row = this.selectSnapshot.get(id);

    return row
      ? parseJsonColumn(snapshotSchema, row.snapshotJson, {
          column: 'snapshot_json',
          owner: `checkpoint ${id}`
        })
      : null;
  }

  override listRecent(limit = 20): CheckpointSummary[] {
    return this.selectRecent.all(limit);
  }
}
