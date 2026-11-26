import type { GameDb } from '../../database.js';
import type { TurnRecord } from './rows.js';

export function getTurn(db: GameDb, id: string): TurnRecord | null {
  return (
    (db
      .prepare(
        `SELECT
               id,
               session_id AS sessionId,
               sequence,
               policy_version_id AS policyVersionId,
               status,
               player_input_event_id AS playerInputEventId,
               gm_response_event_id AS gmResponseEventId,
               started_at AS startedAt,
               completed_at AS completedAt
             FROM turns
             WHERE id = ?`
      )
      .get(id) as TurnRecord | undefined) ?? null
  );
}

export function getLatestTurnForSession(db: GameDb, sessionId: string): TurnRecord | null {
  return (
    (db
      .prepare(
        `SELECT
               id,
               session_id AS sessionId,
               sequence,
               policy_version_id AS policyVersionId,
               status,
               player_input_event_id AS playerInputEventId,
               gm_response_event_id AS gmResponseEventId,
               started_at AS startedAt,
               completed_at AS completedAt
             FROM turns
             WHERE session_id = ?
             ORDER BY sequence DESC
             LIMIT 1`
      )
      .get(sessionId) as TurnRecord | undefined) ?? null
  );
}
