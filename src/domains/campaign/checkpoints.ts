import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { parseJsonColumn, prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const snapshotRowSchema = z.object({ snapshotJson: z.string() });
const checkpointSummaryRowSchema = z.object({ id: z.string(), label: z.string() });
// Snapshots are whatever the caller saved; the scene tools check their shape when they load one.
const snapshotSchema = z.unknown();

type SnapshotRow = z.infer<typeof snapshotRowSchema>;

/** A saved checkpoint's id and label, as `listRecent` returns them. */
export type CheckpointSummary = z.infer<typeof checkpointSummaryRowSchema>;

/** Named snapshots of play, saved during a session and loaded again by id. */
export interface CheckpointService {
  /** Saves the snapshot as JSON under a new id, and returns the id. */
  save(label: string, snapshot: unknown): string;
  /** The snapshot saved under `id`, or `null` when there is none. */
  load(id: string): unknown;
  /** The newest `limit` checkpoints, newest first. */
  listRecent(limit?: number): CheckpointSummary[];
}

export class SqliteCheckpointService implements CheckpointService {
  private readonly selectSnapshot: RowQuery<SnapshotRow>;
  private readonly selectRecent: RowQuery<CheckpointSummary>;

  constructor(private readonly db: GameDb) {
    this.selectSnapshot = prepareRowQuery(db, {
      label: 'checkpoint snapshot',
      row: snapshotRowSchema,
      sql: 'SELECT snapshot_json AS snapshotJson FROM checkpoints WHERE id = ?'
    });
    this.selectRecent = prepareRowQuery(db, {
      label: 'checkpoint',
      row: checkpointSummaryRowSchema,
      sql: `SELECT id, label
           FROM checkpoints
           ORDER BY created_at DESC, rowid DESC
           LIMIT ?`
    });
  }

  save(label: string, snapshot: unknown): string {
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO checkpoints (id, label, snapshot_json) VALUES (?, ?, ?)')
      .run(id, label, JSON.stringify(snapshot));
    return id;
  }

  load(id: string): unknown {
    const row = this.selectSnapshot.get(id);

    return row
      ? parseJsonColumn(snapshotSchema, row.snapshotJson, {
          column: 'snapshot_json',
          owner: `checkpoint ${id}`
        })
      : null;
  }

  listRecent(limit = 20): CheckpointSummary[] {
    return this.selectRecent.all(limit);
  }
}

/** Migration wrapper for SW-65: tests still call it. Removed with the other `createX` wrappers. */
export function createCheckpointService(db: GameDb): CheckpointService {
  return new SqliteCheckpointService(db);
}
