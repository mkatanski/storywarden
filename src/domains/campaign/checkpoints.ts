import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { parseJsonColumn, prepareRowQuery } from '#infra/db/row-query.js';

const snapshotRowSchema = z.object({ snapshotJson: z.string() });
const checkpointSummaryRowSchema = z.object({ id: z.string(), label: z.string() });
// Snapshots are whatever the caller saved; the scene tools check their shape when they load one.
const snapshotSchema = z.unknown();

export function createCheckpointService(db: GameDb) {
  const selectSnapshot = prepareRowQuery(db, {
    label: 'checkpoint snapshot',
    row: snapshotRowSchema,
    sql: 'SELECT snapshot_json AS snapshotJson FROM checkpoints WHERE id = ?'
  });
  const selectRecent = prepareRowQuery(db, {
    label: 'checkpoint',
    row: checkpointSummaryRowSchema,
    sql: `SELECT id, label
           FROM checkpoints
           ORDER BY created_at DESC, rowid DESC
           LIMIT ?`
  });

  return {
    save(label: string, snapshot: unknown) {
      const id = randomUUID();
      db.prepare('INSERT INTO checkpoints (id, label, snapshot_json) VALUES (?, ?, ?)').run(
        id,
        label,
        JSON.stringify(snapshot)
      );
      return id;
    },
    load(id: string) {
      const row = selectSnapshot.get(id);

      return row
        ? parseJsonColumn(snapshotSchema, row.snapshotJson, {
            column: 'snapshot_json',
            owner: `checkpoint ${id}`
          })
        : null;
    },
    listRecent(limit = 20) {
      return selectRecent.all(limit);
    }
  };
}
