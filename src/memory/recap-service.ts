import type { GameDb } from '../db/database.js';

export function createRecapService(db: GameDb) {
  return {
    write(sessionId: string, recap: string) {
      db.prepare('UPDATE sessions SET recap = ? WHERE id = ?').run(recap, sessionId);
    },
    read(sessionId: string) {
      const row = db.prepare('SELECT recap FROM sessions WHERE id = ?').get(sessionId) as
        | { recap: string }
        | undefined;

      return row?.recap ?? '';
    }
  };
}
