import type { GameDb } from '../../database.js';

type TurnRecord = {
  id: string;
  sessionId: string;
  policyVersionId: number;
};

type EventRecord = {
  id: number;
  sessionId: string;
  turnId: string | null;
  policyVersionId: number | null;
};

export function getTurn(db: GameDb, turnId: string): TurnRecord | undefined {
  return db
    .prepare(
      `SELECT
           id,
           session_id AS sessionId,
           policy_version_id AS policyVersionId
         FROM turns
         WHERE id = ?`
    )
    .get(turnId) as TurnRecord | undefined;
}

export function getEvent(db: GameDb, eventId: number): EventRecord | undefined {
  return db
    .prepare(
      `SELECT
           id,
           session_id AS sessionId,
           turn_id AS turnId,
           policy_version_id AS policyVersionId
         FROM event_log
         WHERE id = ?`
    )
    .get(eventId) as EventRecord | undefined;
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
