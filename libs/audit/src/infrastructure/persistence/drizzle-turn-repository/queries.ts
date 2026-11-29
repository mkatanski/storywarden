import { and, desc, eq } from 'drizzle-orm';
import { selectRow, selectRows, turns, type DrizzleDb } from '@storywarden/core/database';
import { turnRecordSchema, type TurnRecord } from '../../../domain/turn.types';

const turnRow = { label: 'turn', row: turnRecordSchema };

const TURN_COLUMNS = {
  id: turns.id,
  sessionId: turns.sessionId,
  sequence: turns.sequence,
  policyVersionId: turns.policyVersionId,
  status: turns.status,
  playerInputEventId: turns.playerInputEventId,
  gmResponseEventId: turns.gmResponseEventId,
  startedAt: turns.startedAt,
  completedAt: turns.completedAt
};

/** Turn reads. */
export class TurnQueries {
  constructor(private readonly db: DrizzleDb) {}

  get(id: string): TurnRecord | null {
    return (
      selectRow(this.db.select(TURN_COLUMNS).from(turns).where(eq(turns.id, id)), turnRow) ?? null
    );
  }

  getLatestForSession(sessionId: string): TurnRecord | null {
    return (
      selectRow(
        this.db
          .select(TURN_COLUMNS)
          .from(turns)
          .where(eq(turns.sessionId, sessionId))
          .orderBy(desc(turns.sequence))
          .limit(1),
        turnRow
      ) ?? null
    );
  }

  listInProgress(sessionId: string): TurnRecord[] {
    return selectRows(
      this.db
        .select(TURN_COLUMNS)
        .from(turns)
        .where(and(eq(turns.sessionId, sessionId), eq(turns.status, 'in_progress')))
        .orderBy(turns.sequence),
      turnRow
    );
  }
}
