import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import { turnRecordSchema, type TurnRecord } from './rows.js';

const TURN_COLUMNS = `
  id,
  session_id AS sessionId,
  sequence,
  policy_version_id AS policyVersionId,
  status,
  player_input_event_id AS playerInputEventId,
  gm_response_event_id AS gmResponseEventId,
  started_at AS startedAt,
  completed_at AS completedAt
`;

/** Turn reads, prepared once. */
export class TurnQueries {
  private readonly selectById: RowQuery<TurnRecord>;
  private readonly selectLatestForSession: RowQuery<TurnRecord>;

  constructor(db: GameDb) {
    this.selectById = prepareRowQuery(db, {
      label: 'turn',
      row: turnRecordSchema,
      sql: `SELECT ${TURN_COLUMNS}
            FROM turns
            WHERE id = ?`
    });
    this.selectLatestForSession = prepareRowQuery(db, {
      label: 'turn',
      row: turnRecordSchema,
      sql: `SELECT ${TURN_COLUMNS}
            FROM turns
            WHERE session_id = ?
            ORDER BY sequence DESC
            LIMIT 1`
    });
  }

  get(id: string): TurnRecord | null {
    return this.selectById.get(id) ?? null;
  }

  getLatestForSession(sessionId: string): TurnRecord | null {
    return this.selectLatestForSession.get(sessionId) ?? null;
  }
}
