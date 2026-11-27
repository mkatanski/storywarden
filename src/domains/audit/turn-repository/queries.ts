import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';
import { turnRecordSchema, type TurnRecord } from './rows.js';

/** Turn reads, prepared once when the repository is created. */
export function prepareTurnQueries(db: GameDb) {
  const selectById = prepareRowQuery(db, {
    label: 'turn',
    row: turnRecordSchema,
    sql: `SELECT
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
  });
  const selectLatestForSession = prepareRowQuery(db, {
    label: 'turn',
    row: turnRecordSchema,
    sql: `SELECT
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
  });

  return {
    getTurn(id: string): TurnRecord | null {
      return selectById.get(id) ?? null;
    },
    getLatestTurnForSession(sessionId: string): TurnRecord | null {
      return selectLatestForSession.get(sessionId) ?? null;
    }
  };
}
