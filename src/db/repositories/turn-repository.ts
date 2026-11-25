import { randomUUID } from 'node:crypto';
import type { GameDb } from '../database.js';

export type TurnRecord = {
  id: string;
  sessionId: string;
  sequence: number;
  policyVersionId: number;
  status: 'in_progress' | 'completed' | 'failed';
  playerInputEventId: number | null;
  gmResponseEventId: number | null;
  startedAt: string;
  completedAt: string | null;
};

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

export function createTurnRepository(db: GameDb) {
  const startTurn = db.transaction((input: { sessionId: string; policyVersionId: number }) => {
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
  });

  const completeTurn = db.transaction(
    (input: { id: string; playerInputEventId: number; gmResponseEventId: number }) => {
      const turn = getTurnState(input.id);

      if (!turn) {
        throw new Error(`Cannot complete missing turn ${input.id}`);
      }

      if (turn.status !== 'in_progress') {
        throw new Error(`Cannot complete turn ${input.id} because it is not in_progress`);
      }

      for (const eventId of [input.playerInputEventId, input.gmResponseEventId]) {
        const event = getTurnEvent(eventId);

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
  );

  const recordGmResponseEventId = db.transaction(
    (input: { id: string; gmResponseEventId: number }) => {
      const turn = getTurnState(input.id);

      if (!turn) {
        throw new Error(`Cannot update missing turn ${input.id}`);
      }

      if (turn.status !== 'in_progress') {
        throw new Error(`Cannot update turn ${input.id} because it is not in_progress`);
      }

      const event = getTurnEvent(input.gmResponseEventId);

      if (!event) {
        throw new Error(
          `Cannot update turn ${input.id} with missing event ${input.gmResponseEventId}`
        );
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
  );

  function getTurnState(id: string) {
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

  function getTurnEvent(eventId: number) {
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

  function assertEventLinkedToTurn(turn: TurnStateRecord, event: TurnEventRecord, turnId: string) {
    if (event.sessionId !== turn.sessionId) {
      throw new Error(`Cannot update turn ${turnId} with event ${event.id} from another session`);
    }

    if (event.turnId !== turn.id) {
      throw new Error(
        `Cannot update turn ${turnId} with event ${event.id} not linked to that turn`
      );
    }

    if (event.policyVersionId !== turn.policyVersionId) {
      throw new Error(
        `Cannot update turn ${turnId} with event ${event.id} from policy version ${String(event.policyVersionId)}`
      );
    }
  }

  const failTurn = db.transaction(
    (input: {
      id: string;
      playerInputEventId?: number | null;
      gmResponseEventId?: number | null;
    }) => {
      const turn = getTurnState(input.id);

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

        const event = getTurnEvent(eventId);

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
  );

  return {
    start(input: { sessionId: string; policyVersionId: number }) {
      return startTurn(input);
    },
    complete(input: { id: string; playerInputEventId: number; gmResponseEventId: number }) {
      completeTurn(input);
    },
    recordGmResponseEventId(input: { id: string; gmResponseEventId: number }) {
      recordGmResponseEventId(input);
    },
    fail(
      input:
        | string
        | {
            id: string;
            playerInputEventId?: number | null;
            gmResponseEventId?: number | null;
          }
    ) {
      failTurn(typeof input === 'string' ? { id: input } : input);
    },
    get(id: string): TurnRecord | null {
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
    },
    getLatestForSession(sessionId: string): TurnRecord | null {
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
  };
}
