import { z } from 'zod';
import type { OwnerAuditEntry } from '../types.js';
import type { Visibility } from '#shared/visibility.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import {
  EXPLANATION_COLUMNS,
  explanationRowSchema,
  hydrateOwnerAuditEntry,
  type ExplanationRow
} from './rows.js';

export type CreateExplanationInput = {
  explanationRef: string;
  eventId: number;
  turnId: string;
  policyVersionId: number;
  stateIds: string[];
  visibility: Visibility;
  decisionKind: string;
  summary: string;
  outcomeEventId?: number | null;
};

const explanationRefRowSchema = z.object({ explanationRef: z.string() });

type ExplanationRefRow = z.infer<typeof explanationRefRowSchema>;

const linkedTurnRowSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  policyVersionId: z.number().int()
});

type LinkedTurn = z.infer<typeof linkedTurnRowSchema>;

const linkedEventRowSchema = z.object({
  id: z.number().int(),
  sessionId: z.string(),
  turnId: z.string().nullable(),
  policyVersionId: z.number().int().nullable()
});

type LinkedEvent = z.infer<typeof linkedEventRowSchema>;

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
  private readonly selectTurn: RowQuery<LinkedTurn>;
  private readonly selectEvent: RowQuery<LinkedEvent>;
  private readonly selectExistingRef: RowQuery<ExplanationRefRow>;
  private readonly selectStored: RowQuery<ExplanationRow>;

  constructor(private readonly db: GameDb) {
    this.selectTurn = prepareRowQuery(db, {
      label: 'explanation turn',
      row: linkedTurnRowSchema,
      sql: `SELECT
             id,
             session_id AS sessionId,
             policy_version_id AS policyVersionId
           FROM turns
           WHERE id = ?`
    });
    this.selectEvent = prepareRowQuery(db, {
      label: 'explanation event',
      row: linkedEventRowSchema,
      sql: `SELECT
             id,
             session_id AS sessionId,
             turn_id AS turnId,
             policy_version_id AS policyVersionId
           FROM event_log
           WHERE id = ?`
    });
    this.selectExistingRef = prepareRowQuery(db, {
      label: 'existing explanation',
      row: explanationRefRowSchema,
      sql: `SELECT explanation_ref AS explanationRef
           FROM turn_explanations
           WHERE event_log_id = ?`
    });
    this.selectStored = prepareRowQuery(db, {
      label: 'turn explanation',
      row: explanationRowSchema,
      sql: `SELECT
             ${EXPLANATION_COLUMNS}
           FROM turn_explanations
           WHERE event_log_id = ?`
    });
  }

  /** Validates the turn and event links, inserts the explanation and reads it back. */
  create(input: CreateExplanationInput): OwnerAuditEntry {
    this.assertLinks(input);

    this.db
      .prepare(
        `INSERT INTO turn_explanations (
           explanation_ref,
           event_log_id,
           turn_id,
           policy_version_id,
           state_ids_json,
           visibility,
           decision_kind,
           summary,
           outcome_event_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.explanationRef,
        input.eventId,
        input.turnId,
        input.policyVersionId,
        JSON.stringify(input.stateIds),
        input.visibility,
        input.decisionKind,
        input.summary,
        input.outcomeEventId ?? null
      );

    const row = this.selectStored.get(input.eventId);

    if (!row) {
      throw new Error(`Failed to load explanation for event ${input.eventId}`);
    }

    return hydrateOwnerAuditEntry(row);
  }

  private assertLinks(input: CreateExplanationInput): void {
    const turn = this.selectTurn.get(input.turnId);

    if (!turn) {
      throw new Error(`Cannot create explanation for missing turn ${input.turnId}`);
    }

    if (turn.policyVersionId !== input.policyVersionId) {
      throw new Error(
        `Cannot create explanation for turn ${input.turnId} with policy version ${input.policyVersionId}`
      );
    }

    const event = this.selectEvent.get(input.eventId);

    if (!event) {
      throw new Error(`Cannot create explanation for missing event ${input.eventId}`);
    }

    validateEventLink('event', event, turn);

    const existing = this.selectExistingRef.get(input.eventId);

    if (existing) {
      throw new Error(
        `Cannot create duplicate explanation for event ${input.eventId}; existing explanation is ${existing.explanationRef}`
      );
    }

    if (input.outcomeEventId !== undefined && input.outcomeEventId !== null) {
      const outcomeEvent = this.selectEvent.get(input.outcomeEventId);

      if (!outcomeEvent) {
        throw new Error(
          `Cannot create explanation with missing outcome event ${input.outcomeEventId}`
        );
      }

      validateEventLink('outcome event', outcomeEvent, turn);
    }
  }
}
