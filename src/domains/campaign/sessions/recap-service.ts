import type { GameDb } from '#infra/db/database.js';

/** A session's running recap. */
export interface RecapService {
  write(sessionId: string, recap: string): void;
  /** The session's recap, or an empty string when the session is missing. */
  read(sessionId: string): string;
}

export class SqliteRecapService implements RecapService {
  constructor(private readonly db: GameDb) {}

  write(sessionId: string, recap: string): void {
    this.db.prepare('UPDATE sessions SET recap = ? WHERE id = ?').run(recap, sessionId);
  }

  read(sessionId: string): string {
    const row = this.db.prepare('SELECT recap FROM sessions WHERE id = ?').get(sessionId) as
      { recap: string } | undefined;

    return row?.recap ?? '';
  }
}

/** Migration wrapper for SW-65: unused today. Removed with the other `createX` wrappers. */
export function createRecapService(db: GameDb): RecapService {
  return new SqliteRecapService(db);
}
