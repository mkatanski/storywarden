import type { GameDb } from '../../database.js';

type TurnStateRecord = {
  id: string;
  sessionId: string;
  policyVersionId: number;
  status: 'in_progress' | 'completed' | 'failed';
  gmResponseEventId: number | null;
};

type TurnEventRecord = {
  id: number;
  sessionId: string;
  turnId: string | null;
  policyVersionId: number | null;
};

export function getTurnState(db: GameDb, id: string) {
  return db
    .prepare(
      `SELECT
           id,
           session_id AS sessionId,
           policy_version_id AS policyVersionId,
           status,
           gm_response_event_id AS gmResponseEventId
         FROM turns
         WHERE id = ?`
    )
    .get(id) as TurnStateRecord | undefined;
}

export function getTurnEvent(db: GameDb, eventId: number) {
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
    .get(eventId) as TurnEventRecord | undefined;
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
