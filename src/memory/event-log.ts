import type { GameDb } from '../db/database.js';
import type { AuditEventEntry, Visibility } from '../audit/types.js';

export function createEventLog(db: GameDb) {
  return {
    append(
      sessionId: string,
      kind: string,
      payload: unknown,
      visibility: Visibility = 'public'
    ) {
      db.prepare(
        'INSERT INTO event_log (session_id, kind, payload_json, visibility) VALUES (?, ?, ?, ?)'
      ).run(sessionId, kind, JSON.stringify(payload), visibility);
    },
    listRecent(sessionId: string, limit = 20) {
      const rows = db
        .prepare(
          `SELECT kind, payload_json AS payloadJson, visibility
           FROM event_log
           WHERE session_id = ?
           ORDER BY id DESC
           LIMIT ?`
        )
        .all(sessionId, limit) as Array<{
          kind: string;
          payloadJson: string;
          visibility: Visibility | null;
        }>;

      return rows.map((row): AuditEventEntry => ({
        kind: row.kind,
        payload: JSON.parse(row.payloadJson) as unknown,
        visibility: row.visibility ?? 'public'
      }));
    },
    listOwnerAudit(sessionId: string) {
      const rows = db
        .prepare(
          `SELECT kind, payload_json AS payloadJson, visibility
           FROM event_log
           WHERE session_id = ?
             AND visibility != 'public'
           ORDER BY id ASC`
        )
        .all(sessionId) as Array<{
        kind: string;
        payloadJson: string;
        visibility: Visibility | null;
      }>;

      return rows.map((row): AuditEventEntry => ({
        kind: row.kind,
        payload: JSON.parse(row.payloadJson) as unknown,
        visibility: row.visibility ?? 'public'
      }));
    }
  };
}
