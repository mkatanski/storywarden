import type { GameDb } from '../db/database.js';
import type { AuditEventEntry, Visibility } from '../audit/types.js';

export function createEventLog(db: GameDb) {
  function getTurnMetadata(turnId: string) {
    return (
      db
        .prepare(
          `SELECT
             id,
             session_id AS sessionId,
             policy_version_id AS policyVersionId
           FROM turns
           WHERE id = ?`
        )
        .get(turnId) as
        | {
            id: string;
            sessionId: string;
            policyVersionId: number;
          }
        | undefined
    );
  }

  return {
    append(
      sessionId: string,
      kind: string,
      payload: unknown,
      visibility: Visibility = 'public',
      metadata: { turnId?: string; policyVersionId?: number } = {}
    ) {
      if (metadata.turnId === undefined && metadata.policyVersionId !== undefined) {
        throw new Error('Cannot append event with policyVersionId without turnId');
      }

      if (metadata.turnId) {
        const turn = getTurnMetadata(metadata.turnId);

        if (!turn) {
          throw new Error(`Cannot append event for missing turn ${metadata.turnId}`);
        }

        if (turn.sessionId !== sessionId) {
          throw new Error(`Cannot append event for turn ${metadata.turnId} in another session`);
        }

        if (
          metadata.policyVersionId !== undefined &&
          metadata.policyVersionId !== turn.policyVersionId
        ) {
          throw new Error(
            `Cannot append event with policy version ${metadata.policyVersionId} for turn ${metadata.turnId}`
          );
        }

        metadata = {
          ...metadata,
          policyVersionId: turn.policyVersionId
        };
      }

      const result = db
        .prepare(
          `INSERT INTO event_log (
             session_id,
             kind,
             payload_json,
             visibility,
             turn_id,
             policy_version_id
           ) VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          sessionId,
          kind,
          JSON.stringify(payload),
          visibility,
          metadata.turnId ?? null,
          metadata.policyVersionId ?? null
        ) as { lastInsertRowid: number | bigint };

      return Number(result.lastInsertRowid);
    },
    listRecent(sessionId: string, limit = 20) {
      const rows = db
        .prepare(
          `SELECT
             id AS eventId,
             kind,
             payload_json AS payloadJson,
             visibility,
             turn_id AS turnId,
             policy_version_id AS policyVersionId,
             created_at AS createdAt
           FROM event_log
           WHERE session_id = ?
           ORDER BY id DESC
           LIMIT ?`
        )
        .all(sessionId, limit) as Array<{
          eventId: number;
          kind: string;
          payloadJson: string;
          visibility: Visibility | null;
          turnId: string | null;
          policyVersionId: number | null;
          createdAt: string;
        }>;

      return rows.map((row): AuditEventEntry => ({
        eventId: row.eventId,
        kind: row.kind,
        payload: JSON.parse(row.payloadJson) as unknown,
        visibility: row.visibility ?? 'public',
        turnId: row.turnId,
        policyVersionId: row.policyVersionId,
        createdAt: row.createdAt
      }));
    },
    listOwnerAudit(sessionId: string) {
      const rows = db
        .prepare(
          `SELECT
             id AS eventId,
             kind,
             payload_json AS payloadJson,
             visibility,
             turn_id AS turnId,
             policy_version_id AS policyVersionId,
             created_at AS createdAt
           FROM event_log
           WHERE session_id = ?
             AND visibility != 'public'
           ORDER BY id ASC`
        )
        .all(sessionId) as Array<{
          eventId: number;
          kind: string;
          payloadJson: string;
          visibility: Visibility | null;
          turnId: string | null;
          policyVersionId: number | null;
          createdAt: string;
        }>;

      return rows.map((row): AuditEventEntry => ({
        eventId: row.eventId,
        kind: row.kind,
        payload: JSON.parse(row.payloadJson) as unknown,
        visibility: row.visibility ?? 'public',
        turnId: row.turnId,
        policyVersionId: row.policyVersionId,
        createdAt: row.createdAt
      }));
    }
  };
}
