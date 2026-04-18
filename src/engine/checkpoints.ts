import { randomUUID } from 'node:crypto';
import type { GameDb } from '../db/database.js';

export function createCheckpointService(db: GameDb) {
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
      const row = db
        .prepare('SELECT snapshot_json AS snapshotJson FROM checkpoints WHERE id = ?')
        .get(id) as { snapshotJson: string } | undefined;

      return row ? (JSON.parse(row.snapshotJson) as unknown) : null;
    },
    listRecent(limit = 20) {
      return db
        .prepare(
          `SELECT id, label
           FROM checkpoints
           ORDER BY created_at DESC, rowid DESC
           LIMIT ?`
        )
        .all(limit) as Array<{ id: string; label: string }>;
    }
  };
}
