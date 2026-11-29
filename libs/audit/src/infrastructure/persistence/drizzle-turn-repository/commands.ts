import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  campaigns,
  eventLog,
  runStatement,
  selectExists,
  selectRow,
  sessions,
  turns,
  type DrizzleDb
} from '@storywarden/core/database';
import { turnStatusSchema, type StartedTurn } from '../../../domain/turn.types';
import type {
  CompleteTurnInput,
  FailTurnInput,
  RecordGmResponseEventIdInput,
  StartTurnInput
} from '../../../application/ports/turn.repository';

/** The verb a command names in its errors. */
type TurnChange = 'complete' | 'update' | 'fail';

const turnSessionRow = {
  label: 'turn session',
  row: z.object({ sessionId: z.string(), campaignId: z.string(), status: z.string() })
};

const nextSequenceRow = {
  label: 'next turn sequence',
  row: z.object({ nextSequence: z.number().int() })
};

const turnStateRow = {
  label: 'turn state',
  row: z.object({
    id: z.string(),
    sessionId: z.string(),
    policyVersionId: z.number().int(),
    status: turnStatusSchema,
    gmResponseEventId: z.number().int().nullable()
  })
};

type TurnStateRecord = z.infer<typeof turnStateRow.row>;

const turnEventRow = {
  label: 'turn event',
  row: z.object({
    id: z.number().int(),
    sessionId: z.string(),
    turnId: z.string().nullable(),
    policyVersionId: z.number().int().nullable()
  })
};

type TurnEventRecord = z.infer<typeof turnEventRow.row>;

/** Throws unless the event belongs to the turn's session, the turn itself and its policy version. */
function assertEventLinkedToTurn(turn: TurnStateRecord, event: TurnEventRecord, turnId: string) {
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

/**
 * The turn writes. Each method runs inside the transaction that `DrizzleTurnRepository` opens.
 * The reads of `sessions` and `campaigns` only check references; this class never writes them.
 */
export class TurnCommands {
  constructor(private readonly db: DrizzleDb) {}

  start(input: StartTurnInput): StartedTurn {
    const session = selectRow(
      this.db
        .select({
          sessionId: sessions.id,
          campaignId: sessions.campaignId,
          status: sessions.status
        })
        .from(sessions)
        .where(eq(sessions.id, input.sessionId)),
      turnSessionRow
    );

    if (!session) {
      throw new Error(`Cannot start turn for missing session ${input.sessionId}`);
    }

    // A session ends once, and nothing plays in it after that.
    if (session.status === 'closed') {
      throw new Error(`Cannot start turn for session ${input.sessionId}: the session has ended`);
    }

    const policyVersionActive = selectExists(
      this.db
        .select({ found: sql`1` })
        .from(campaigns)
        .where(
          and(
            eq(campaigns.id, session.campaignId),
            eq(campaigns.activePolicyVersion, input.policyVersionId)
          )
        )
    );

    if (!policyVersionActive) {
      throw new Error(
        `Cannot start turn for session ${input.sessionId} with inactive policy version ${input.policyVersionId}`
      );
    }

    // The aggregate always returns one row. A raw `sql` field comes back as a bigint, so it is
    // mapped to a number.
    const nextSequence =
      selectRow(
        this.db
          .select({
            nextSequence: sql`COALESCE(MAX(${turns.sequence}), 0) + 1`.mapWith(Number)
          })
          .from(turns)
          .where(eq(turns.sessionId, input.sessionId)),
        nextSequenceRow
      )?.nextSequence ?? 1;
    const id = randomUUID();

    runStatement(
      this.db.insert(turns).values({
        id,
        sessionId: input.sessionId,
        sequence: nextSequence,
        policyVersionId: input.policyVersionId,
        status: 'in_progress'
      })
    );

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
      if (eventId !== undefined) {
        this.requireLinkedEvent(turn, eventId, 'complete');
      }
    }

    runStatement(
      this.db
        .update(turns)
        .set({
          status: 'completed',
          playerInputEventId: input.playerInputEventId ?? null,
          gmResponseEventId: input.gmResponseEventId ?? null,
          completedAt: sql`CURRENT_TIMESTAMP`
        })
        .where(eq(turns.id, input.id))
    );
  }

  recordGmResponseEventId(input: RecordGmResponseEventIdInput): void {
    const turn = this.requireTurnInProgress(input.id, 'update');

    this.requireLinkedEvent(turn, input.gmResponseEventId, 'update');

    if (turn.gmResponseEventId !== null && turn.gmResponseEventId !== input.gmResponseEventId) {
      throw new Error(
        `Cannot update turn ${input.id} with conflicting gm_response_event_id ${input.gmResponseEventId}`
      );
    }

    runStatement(
      this.db
        .update(turns)
        .set({
          gmResponseEventId: sql`COALESCE(${turns.gmResponseEventId}, ${input.gmResponseEventId})`
        })
        .where(eq(turns.id, input.id))
    );
  }

  fail(input: FailTurnInput): void {
    const turn = this.requireTurnInProgress(input.id, 'fail');

    for (const eventId of [input.playerInputEventId, input.gmResponseEventId]) {
      if (eventId !== undefined && eventId !== null) {
        this.requireLinkedEvent(turn, eventId, 'fail');
      }
    }

    runStatement(
      this.db
        .update(turns)
        .set({
          status: 'failed',
          playerInputEventId: sql`COALESCE(${input.playerInputEventId ?? null}, ${turns.playerInputEventId})`,
          gmResponseEventId: sql`COALESCE(${input.gmResponseEventId ?? null}, ${turns.gmResponseEventId})`,
          completedAt: sql`CURRENT_TIMESTAMP`
        })
        .where(eq(turns.id, input.id))
    );
  }

  private requireTurnInProgress(id: string, change: TurnChange): TurnStateRecord {
    const turn = selectRow(
      this.db
        .select({
          id: turns.id,
          sessionId: turns.sessionId,
          policyVersionId: turns.policyVersionId,
          status: turns.status,
          gmResponseEventId: turns.gmResponseEventId
        })
        .from(turns)
        .where(eq(turns.id, id)),
      turnStateRow
    );

    if (!turn) {
      throw new Error(`Cannot ${change} missing turn ${id}`);
    }

    if (turn.status !== 'in_progress') {
      throw new Error(`Cannot ${change} turn ${id} because it is not in_progress`);
    }

    return turn;
  }

  private requireLinkedEvent(turn: TurnStateRecord, eventId: number, change: TurnChange): void {
    const event = selectRow(
      this.db
        .select({
          id: eventLog.id,
          sessionId: eventLog.sessionId,
          turnId: eventLog.turnId,
          policyVersionId: eventLog.policyVersionId
        })
        .from(eventLog)
        .where(eq(eventLog.id, eventId)),
      turnEventRow
    );

    if (!event) {
      throw new Error(`Cannot ${change} turn ${turn.id} with missing event ${eventId}`);
    }

    assertEventLinkedToTurn(turn, event, turn.id);
  }
}
