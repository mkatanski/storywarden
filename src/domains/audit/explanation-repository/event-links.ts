import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const turnRowSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  policyVersionId: z.number().int()
});

type TurnRecord = z.infer<typeof turnRowSchema>;

const eventRowSchema = z.object({
  id: z.number().int(),
  sessionId: z.string(),
  turnId: z.string().nullable(),
  policyVersionId: z.number().int().nullable()
});

type EventRecord = z.infer<typeof eventRowSchema>;

/** The turn and event reads an explanation is checked against, prepared once. */
export class ExplanationEventLinks {
  private readonly selectTurn: RowQuery<TurnRecord>;
  private readonly selectEvent: RowQuery<EventRecord>;

  constructor(db: GameDb) {
    this.selectTurn = prepareRowQuery(db, {
      label: 'explanation turn',
      row: turnRowSchema,
      sql: `SELECT
             id,
             session_id AS sessionId,
             policy_version_id AS policyVersionId
           FROM turns
           WHERE id = ?`
    });
    this.selectEvent = prepareRowQuery(db, {
      label: 'explanation event',
      row: eventRowSchema,
      sql: `SELECT
             id,
             session_id AS sessionId,
             turn_id AS turnId,
             policy_version_id AS policyVersionId
           FROM event_log
           WHERE id = ?`
    });
  }

  getTurn(turnId: string): TurnRecord | undefined {
    return this.selectTurn.get(turnId);
  }

  getEvent(eventId: number): EventRecord | undefined {
    return this.selectEvent.get(eventId);
  }
}

/** Throws unless the event belongs to the turn's session, the turn itself and its policy version. */
export function validateEventLink(
  label: 'event' | 'outcome event',
  event: EventRecord,
  turn: TurnRecord
): void {
  if (event.sessionId !== turn.sessionId) {
    throw new Error(`Cannot attach explanation to ${label} ${event.id} from another session`);
  }

  if (event.turnId !== turn.id) {
    throw new Error(
      `Cannot attach explanation to ${label} ${event.id} not linked to turn ${turn.id}`
    );
  }

  if (event.policyVersionId !== turn.policyVersionId) {
    throw new Error(
      `Cannot attach explanation to ${label} ${event.id} from policy version ${String(event.policyVersionId)}`
    );
  }
}
