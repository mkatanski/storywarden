import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import { turnStatusSchema } from './rows.js';

const turnStateRowSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  policyVersionId: z.number().int(),
  status: turnStatusSchema,
  gmResponseEventId: z.number().int().nullable()
});

export type TurnStateRecord = z.infer<typeof turnStateRowSchema>;

const turnEventRowSchema = z.object({
  id: z.number().int(),
  sessionId: z.string(),
  turnId: z.string().nullable(),
  policyVersionId: z.number().int().nullable()
});

export type TurnEventRecord = z.infer<typeof turnEventRowSchema>;

/** The turn and event reads the turn commands check links with, prepared once. */
export class TurnEventLinks {
  private readonly selectTurnState: RowQuery<TurnStateRecord>;
  private readonly selectTurnEvent: RowQuery<TurnEventRecord>;

  constructor(db: GameDb) {
    this.selectTurnState = prepareRowQuery(db, {
      label: 'turn state',
      row: turnStateRowSchema,
      sql: `SELECT
             id,
             session_id AS sessionId,
             policy_version_id AS policyVersionId,
             status,
             gm_response_event_id AS gmResponseEventId
           FROM turns
           WHERE id = ?`
    });
    this.selectTurnEvent = prepareRowQuery(db, {
      label: 'turn event',
      row: turnEventRowSchema,
      sql: `SELECT
             id,
             session_id AS sessionId,
             turn_id AS turnId,
             policy_version_id AS policyVersionId
           FROM event_log
           WHERE id = ?`
    });
  }

  getTurnState(id: string): TurnStateRecord | undefined {
    return this.selectTurnState.get(id);
  }

  getTurnEvent(eventId: number): TurnEventRecord | undefined {
    return this.selectTurnEvent.get(eventId);
  }
}

/** Throws unless the event belongs to the turn's session, the turn itself and its policy version. */
export function assertEventLinkedToTurn(
  turn: TurnStateRecord,
  event: TurnEventRecord,
  turnId: string
) {
  if (event.sessionId !== turn.sessionId) {
    throw new Error(`Cannot update turn ${turnId} with event ${event.id} from another session`);
  }

  if (event.turnId !== turn.id) {
    throw new Error(`Cannot update turn ${turnId} with event ${event.id} not linked to that turn`);
  }

  if (event.policyVersionId !== turn.policyVersionId) {
    throw new Error(
      `Cannot update turn ${turnId} with event ${event.id} from policy version ${String(event.policyVersionId)}`
    );
  }
}
