import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import {
  prepareExistsQuery,
  prepareRowQuery,
  type ExistsQuery,
  type RowQuery
} from '#infra/db/row-query.js';
import { assertEventLinkedToTurn, TurnEventLinks, type TurnStateRecord } from './event-links.js';
import type { StartedTurn } from './rows.js';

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

/** The verb a command names in its errors. */
type TurnChange = 'complete' | 'update' | 'fail';

const turnSessionRowSchema = z.object({
  sessionId: z.string(),
  campaignId: z.string()
});

type TurnSessionRow = z.infer<typeof turnSessionRowSchema>;

const nextSequenceRowSchema = z.object({ nextSequence: z.number().int() });

type NextSequenceRow = z.infer<typeof nextSequenceRowSchema>;

/**
 * The turn writes. Each method runs inside the transaction that `SqliteTurnRepository` opens.
 * The reads of `sessions` and `campaigns` only check references; this class never writes them.
 */
export class TurnCommands {
  private readonly links: TurnEventLinks;
  private readonly selectSession: RowQuery<TurnSessionRow>;
  private readonly activePolicyVersion: ExistsQuery;
  private readonly selectNextSequence: RowQuery<NextSequenceRow>;

  constructor(private readonly db: GameDb) {
    this.links = new TurnEventLinks(db);
    this.selectSession = prepareRowQuery(db, {
      label: 'turn session',
      row: turnSessionRowSchema,
      sql: `SELECT
             sessions.id AS sessionId,
             sessions.campaign_id AS campaignId
           FROM sessions
           WHERE sessions.id = ?`
    });
    this.activePolicyVersion = prepareExistsQuery(
      db,
      `SELECT 1
         FROM campaigns
         WHERE id = ?
           AND active_policy_version = ?`
    );
    this.selectNextSequence = prepareRowQuery(db, {
      label: 'next turn sequence',
      row: nextSequenceRowSchema,
      sql: `SELECT COALESCE(MAX(sequence), 0) + 1 AS nextSequence
           FROM turns
           WHERE session_id = ?`
    });
  }

  start(input: StartTurnInput): StartedTurn {
    const session = this.selectSession.get(input.sessionId);

    if (!session) {
      throw new Error(`Cannot start turn for missing session ${input.sessionId}`);
    }

    if (!this.activePolicyVersion.exists(session.campaignId, input.policyVersionId)) {
      throw new Error(
        `Cannot start turn for session ${input.sessionId} with inactive policy version ${input.policyVersionId}`
      );
    }

    // The aggregate always returns one row.
    const nextSequence = this.selectNextSequence.get(input.sessionId)?.nextSequence ?? 1;
    const id = randomUUID();

    this.db
      .prepare(
        `INSERT INTO turns (id, session_id, sequence, policy_version_id, status)
         VALUES (?, ?, ?, ?, 'in_progress')`
      )
      .run(id, input.sessionId, nextSequence, input.policyVersionId);

    return {
      id,
      sessionId: input.sessionId,
      sequence: nextSequence,
      policyVersionId: input.policyVersionId,
      status: 'in_progress'
    };
  }

  complete(input: CompleteTurnInput): void {
    const turn = this.requireTurnInProgress(input.id, 'complete');

    for (const eventId of [input.playerInputEventId, input.gmResponseEventId]) {
      this.requireLinkedEvent(turn, eventId, 'complete');
    }

    this.db
      .prepare(
        `UPDATE turns
         SET status = 'completed',
             player_input_event_id = ?,
             gm_response_event_id = ?,
             completed_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(input.playerInputEventId, input.gmResponseEventId, input.id);
  }

  recordGmResponseEventId(input: RecordGmResponseEventIdInput): void {
    const turn = this.requireTurnInProgress(input.id, 'update');

    this.requireLinkedEvent(turn, input.gmResponseEventId, 'update');

    if (turn.gmResponseEventId !== null && turn.gmResponseEventId !== input.gmResponseEventId) {
      throw new Error(
        `Cannot update turn ${input.id} with conflicting gm_response_event_id ${input.gmResponseEventId}`
      );
    }

    this.db
      .prepare(
        `UPDATE turns
         SET gm_response_event_id = COALESCE(gm_response_event_id, ?)
         WHERE id = ?`
      )
      .run(input.gmResponseEventId, input.id);
  }

  fail(input: FailTurnInput): void {
    const turn = this.requireTurnInProgress(input.id, 'fail');

    for (const eventId of [input.playerInputEventId, input.gmResponseEventId]) {
      if (eventId !== undefined && eventId !== null) {
        this.requireLinkedEvent(turn, eventId, 'fail');
      }
    }

    this.db
      .prepare(
        `UPDATE turns
         SET status = 'failed',
             player_input_event_id = COALESCE(?, player_input_event_id),
             gm_response_event_id = COALESCE(?, gm_response_event_id),
             completed_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(input.playerInputEventId ?? null, input.gmResponseEventId ?? null, input.id);
  }

  private requireTurnInProgress(id: string, change: TurnChange): TurnStateRecord {
    const turn = this.links.getTurnState(id);

    if (!turn) {
      throw new Error(`Cannot ${change} missing turn ${id}`);
    }

    if (turn.status !== 'in_progress') {
      throw new Error(`Cannot ${change} turn ${id} because it is not in_progress`);
    }

    return turn;
  }

  private requireLinkedEvent(turn: TurnStateRecord, eventId: number, change: TurnChange): void {
    const event = this.links.getTurnEvent(eventId);

    if (!event) {
      throw new Error(`Cannot ${change} turn ${turn.id} with missing event ${eventId}`);
    }

    assertEventLinkedToTurn(turn, event, turn.id);
  }
}
