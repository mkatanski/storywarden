import { randomUUID } from 'node:crypto';
import type { GameDb } from '../../database.js';
import { assertEventLinkedToTurn, getTurnEvent, getTurnState } from './event-links.js';

export type StartTurnInput = { sessionId: string; policyVersionId: number };

export type CompleteTurnInput = {
  id: string;
  playerInputEventId: number;
  gmResponseEventId: number;
};

export type RecordGmResponseEventIdInput = { id: string; gmResponseEventId: number };

export type FailTurnInput = {
  id: string;
  playerInputEventId?: number | null;
  gmResponseEventId?: number | null;
};

// Each command runs inside the transaction that `createTurnRepository` wraps it in.

export function startTurn(db: GameDb, input: StartTurnInput) {
  const session = db
    .prepare(
      `SELECT
           sessions.id AS sessionId,
           sessions.campaign_id AS campaignId
         FROM sessions
         WHERE sessions.id = ?`
    )
    .get(input.sessionId) as
    | {
        sessionId: string;
        campaignId: string;
      }
    | undefined;

  if (!session) {
    throw new Error(`Cannot start turn for missing session ${input.sessionId}`);
  }

  const policyVersion = db
    .prepare(
      `SELECT 1
         FROM campaigns
         WHERE id = ?
           AND active_policy_version = ?`
    )
    .get(session.campaignId, input.policyVersionId) as { 1: number } | undefined;

  if (!policyVersion) {
    throw new Error(
      `Cannot start turn for session ${input.sessionId} with inactive policy version ${input.policyVersionId}`
    );
  }

  const row = db
    .prepare(
      `SELECT COALESCE(MAX(sequence), 0) + 1 AS nextSequence
         FROM turns
         WHERE session_id = ?`
    )
    .get(input.sessionId) as { nextSequence: number };

  const id = randomUUID();

  db.prepare(
    `INSERT INTO turns (id, session_id, sequence, policy_version_id, status)
       VALUES (?, ?, ?, ?, 'in_progress')`
  ).run(id, input.sessionId, row.nextSequence, input.policyVersionId);

  return {
    id,
    sessionId: input.sessionId,
    sequence: row.nextSequence,
    policyVersionId: input.policyVersionId,
    status: 'in_progress' as const
  };
}

export function completeTurn(db: GameDb, input: CompleteTurnInput) {
  const turn = getTurnState(db, input.id);

  if (!turn) {
    throw new Error(`Cannot complete missing turn ${input.id}`);
  }

  if (turn.status !== 'in_progress') {
    throw new Error(`Cannot complete turn ${input.id} because it is not in_progress`);
  }

  for (const eventId of [input.playerInputEventId, input.gmResponseEventId]) {
    const event = getTurnEvent(db, eventId);

    if (!event) {
      throw new Error(`Cannot complete turn ${input.id} with missing event ${eventId}`);
    }

    assertEventLinkedToTurn(turn, event, input.id);
  }

  db.prepare(
    `UPDATE turns
       SET status = 'completed',
           player_input_event_id = ?,
           gm_response_event_id = ?,
           completed_at = CURRENT_TIMESTAMP
       WHERE id = ?`
  ).run(input.playerInputEventId, input.gmResponseEventId, input.id);
}

export function recordGmResponseEventId(db: GameDb, input: RecordGmResponseEventIdInput) {
  const turn = getTurnState(db, input.id);

  if (!turn) {
    throw new Error(`Cannot update missing turn ${input.id}`);
  }

  if (turn.status !== 'in_progress') {
    throw new Error(`Cannot update turn ${input.id} because it is not in_progress`);
  }

  const event = getTurnEvent(db, input.gmResponseEventId);

  if (!event) {
    throw new Error(`Cannot update turn ${input.id} with missing event ${input.gmResponseEventId}`);
  }

  assertEventLinkedToTurn(turn, event, input.id);

  if (turn.gmResponseEventId !== null && turn.gmResponseEventId !== input.gmResponseEventId) {
    throw new Error(
      `Cannot update turn ${input.id} with conflicting gm_response_event_id ${input.gmResponseEventId}`
    );
  }

  db.prepare(
    `UPDATE turns
       SET gm_response_event_id = COALESCE(gm_response_event_id, ?)
       WHERE id = ?`
  ).run(input.gmResponseEventId, input.id);
}

export function failTurn(db: GameDb, input: FailTurnInput) {
  const turn = getTurnState(db, input.id);

  if (!turn) {
    throw new Error(`Cannot fail missing turn ${input.id}`);
  }

  if (turn.status !== 'in_progress') {
    throw new Error(`Cannot fail turn ${input.id} because it is not in_progress`);
  }

  for (const eventId of [input.playerInputEventId, input.gmResponseEventId]) {
    if (eventId === undefined || eventId === null) {
      continue;
    }

    const event = getTurnEvent(db, eventId);

    if (!event) {
      throw new Error(`Cannot fail turn ${input.id} with missing event ${eventId}`);
    }

    assertEventLinkedToTurn(turn, event, input.id);
  }

  db.prepare(
    `UPDATE turns
       SET status = 'failed',
           player_input_event_id = COALESCE(?, player_input_event_id),
           gm_response_event_id = COALESCE(?, gm_response_event_id),
           completed_at = CURRENT_TIMESTAMP
       WHERE id = ?`
  ).run(input.playerInputEventId ?? null, input.gmResponseEventId ?? null, input.id);
}
