import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { OwnerAuditEntry } from '../../../domain/audit.types';
import type { CreateExplanationInput } from '../../../application/ports/explanation.repository';
import {
  eventLog,
  runStatement,
  selectRow,
  turnExplanations,
  turns,
  type DrizzleDb
} from '@storywarden/core/database';
import { EXPLANATION_COLUMNS, explanationRow, hydrateOwnerAuditEntry } from './rows';

const explanationRefRow = {
  label: 'existing explanation',
  row: z.object({ explanationRef: z.string() })
};

const linkedTurnRow = {
  label: 'explanation turn',
  row: z.object({
    id: z.string(),
    sessionId: z.string(),
    policyVersionId: z.number().int()
  })
};

type LinkedTurn = z.infer<typeof linkedTurnRow.row>;

const linkedEventRow = {
  label: 'explanation event',
  row: z.object({
    id: z.number().int(),
    sessionId: z.string(),
    turnId: z.string().nullable(),
    policyVersionId: z.number().int().nullable()
  })
};

type LinkedEvent = z.infer<typeof linkedEventRow.row>;

/** Throws unless the event belongs to the turn's session, the turn itself and its policy version. */
function validateEventLink(
  label: 'event' | 'outcome event',
  event: LinkedEvent,
  turn: LinkedTurn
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

/** The explanation writes. Each method runs inside the transaction the repository opens. */
export class ExplanationCommands {
  constructor(private readonly db: DrizzleDb) {}

  /** Validates the turn and event links, inserts the explanation and reads it back. */
  create(input: CreateExplanationInput): OwnerAuditEntry {
    this.assertLinks(input);

    runStatement(
      this.db.insert(turnExplanations).values({
        explanationRef: input.explanationRef,
        eventLogId: input.eventId,
        turnId: input.turnId,
        policyVersionId: input.policyVersionId,
        stateIdsJson: JSON.stringify(input.stateIds),
        visibility: input.visibility,
        decisionKind: input.decisionKind,
        summary: input.summary,
        outcomeEventId: input.outcomeEventId ?? null
      })
    );

    const row = selectRow(
      this.db
        .select(EXPLANATION_COLUMNS)
        .from(turnExplanations)
        .where(eq(turnExplanations.eventLogId, input.eventId)),
      explanationRow
    );

    if (!row) {
      throw new Error(`Failed to load explanation for event ${input.eventId}`);
    }

    return hydrateOwnerAuditEntry(row);
  }

  private selectTurn(turnId: string): LinkedTurn | undefined {
    return selectRow(
      this.db
        .select({
          id: turns.id,
          sessionId: turns.sessionId,
          policyVersionId: turns.policyVersionId
        })
        .from(turns)
        .where(eq(turns.id, turnId)),
      linkedTurnRow
    );
  }

  private selectEvent(eventId: number): LinkedEvent | undefined {
    return selectRow(
      this.db
        .select({
          id: eventLog.id,
          sessionId: eventLog.sessionId,
          turnId: eventLog.turnId,
          policyVersionId: eventLog.policyVersionId
        })
        .from(eventLog)
        .where(eq(eventLog.id, eventId)),
      linkedEventRow
    );
  }

  private assertLinks(input: CreateExplanationInput): void {
    const turn = this.selectTurn(input.turnId);

    if (!turn) {
      throw new Error(`Cannot create explanation for missing turn ${input.turnId}`);
    }

    if (turn.policyVersionId !== input.policyVersionId) {
      throw new Error(
        `Cannot create explanation for turn ${input.turnId} with policy version ${input.policyVersionId}`
      );
    }

    const event = this.selectEvent(input.eventId);

    if (!event) {
      throw new Error(`Cannot create explanation for missing event ${input.eventId}`);
    }

    validateEventLink('event', event, turn);

    const existing = selectRow(
      this.db
        .select({ explanationRef: turnExplanations.explanationRef })
        .from(turnExplanations)
        .where(eq(turnExplanations.eventLogId, input.eventId)),
      explanationRefRow
    );

    if (existing) {
      throw new Error(
        `Cannot create duplicate explanation for event ${input.eventId}; existing explanation is ${existing.explanationRef}`
      );
    }

    if (input.outcomeEventId !== undefined && input.outcomeEventId !== null) {
      const outcomeEvent = this.selectEvent(input.outcomeEventId);

      if (!outcomeEvent) {
        throw new Error(
          `Cannot create explanation with missing outcome event ${input.outcomeEventId}`
        );
      }

      validateEventLink('outcome event', outcomeEvent, turn);
    }
  }
}
