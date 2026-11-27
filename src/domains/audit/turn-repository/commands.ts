import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareExistsQuery, prepareRowQuery } from '#infra/db/row-query.js';
import { assertEventLinkedToTurn, prepareTurnEventLinks } from './event-links.js';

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

const turnSessionRowSchema = z.object({
  sessionId: z.string(),
  campaignId: z.string()
});

const nextSequenceRowSchema = z.object({ nextSequence: z.number().int() });

/** The reads the turn commands make, prepared once when the repository is created. */
export function prepareTurnCommandLookups(db: GameDb) {
  return {
    ...prepareTurnEventLinks(db),
    session: prepareRowQuery(db, {
      label: 'turn session',
      row: turnSessionRowSchema,
      sql: `SELECT
           sessions.id AS sessionId,
           sessions.campaign_id AS campaignId
         FROM sessions
         WHERE sessions.id = ?`
    }),
    activePolicyVersion: prepareExistsQuery(
      db,
      `SELECT 1
         FROM campaigns
         WHERE id = ?
           AND active_policy_version = ?`
    ),
    nextSequence: prepareRowQuery(db, {
      label: 'next turn sequence',
      row: nextSequenceRowSchema,
      sql: `SELECT COALESCE(MAX(sequence), 0) + 1 AS nextSequence
         FROM turns
         WHERE session_id = ?`
    })
  };
}

export type TurnCommandLookups = ReturnType<typeof prepareTurnCommandLookups>;

// Each command runs inside the transaction that `createTurnRepository` wraps it in.

export function startTurn(db: GameDb, lookups: TurnCommandLookups, input: StartTurnInput) {
  const session = lookups.session.get(input.sessionId);

  if (!session) {
    throw new Error(`Cannot start turn for missing session ${input.sessionId}`);
  }

  if (!lookups.activePolicyVersion.exists(session.campaignId, input.policyVersionId)) {
    throw new Error(
      `Cannot start turn for session ${input.sessionId} with inactive policy version ${input.policyVersionId}`
    );
  }

  // The aggregate always returns one row.
  const nextSequence = lookups.nextSequence.get(input.sessionId)?.nextSequence ?? 1;
  const id = randomUUID();

  db.prepare(
    `INSERT INTO turns (id, session_id, sequence, policy_version_id, status)
       VALUES (?, ?, ?, ?, 'in_progress')`
  ).run(id, input.sessionId, nextSequence, input.policyVersionId);

  return {
    id,
    sessionId: input.sessionId,
    sequence: nextSequence,
    policyVersionId: input.policyVersionId,
    status: 'in_progress' as const
  };
}

export function completeTurn(db: GameDb, lookups: TurnCommandLookups, input: CompleteTurnInput) {
  const turn = lookups.getTurnState(input.id);

  if (!turn) {
    throw new Error(`Cannot complete missing turn ${input.id}`);
  }

  if (turn.status !== 'in_progress') {
    throw new Error(`Cannot complete turn ${input.id} because it is not in_progress`);
  }

  for (const eventId of [input.playerInputEventId, input.gmResponseEventId]) {
    const event = lookups.getTurnEvent(eventId);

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

export function recordGmResponseEventId(
  db: GameDb,
  lookups: TurnCommandLookups,
  input: RecordGmResponseEventIdInput
) {
  const turn = lookups.getTurnState(input.id);

  if (!turn) {
    throw new Error(`Cannot update missing turn ${input.id}`);
  }

  if (turn.status !== 'in_progress') {
    throw new Error(`Cannot update turn ${input.id} because it is not in_progress`);
  }

  const event = lookups.getTurnEvent(input.gmResponseEventId);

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

export function failTurn(db: GameDb, lookups: TurnCommandLookups, input: FailTurnInput) {
  const turn = lookups.getTurnState(input.id);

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

    const event = lookups.getTurnEvent(eventId);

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
