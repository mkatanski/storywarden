import type { OwnerAuditEntry, Visibility } from '../../../audit/types.js';
import type { GameDb } from '../../database.js';
import { getEvent, getTurn, validateEventLink } from './event-links.js';
import { EXPLANATION_COLUMNS, hydrateOwnerAuditEntry, type ExplanationRow } from './rows.js';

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

/**
 * Validates the turn and event links, inserts the explanation and reads it back. Runs inside the
 * transaction that `createExplanationRepository` wraps it in.
 */
export function createExplanation(db: GameDb, input: CreateExplanationInput): OwnerAuditEntry {
  const turn = getTurn(db, input.turnId);

  if (!turn) {
    throw new Error(`Cannot create explanation for missing turn ${input.turnId}`);
  }

  if (turn.policyVersionId !== input.policyVersionId) {
    throw new Error(
      `Cannot create explanation for turn ${input.turnId} with policy version ${input.policyVersionId}`
    );
  }

  const event = getEvent(db, input.eventId);

  if (!event) {
    throw new Error(`Cannot create explanation for missing event ${input.eventId}`);
  }

  validateEventLink('event', event, turn);

  const existing = db
    .prepare(
      `SELECT explanation_ref AS explanationRef
         FROM turn_explanations
         WHERE event_log_id = ?`
    )
    .get(input.eventId) as { explanationRef: string } | undefined;

  if (existing) {
    throw new Error(
      `Cannot create duplicate explanation for event ${input.eventId}; existing explanation is ${existing.explanationRef}`
    );
  }

  if (input.outcomeEventId !== undefined && input.outcomeEventId !== null) {
    const outcomeEvent = getEvent(db, input.outcomeEventId);

    if (!outcomeEvent) {
      throw new Error(
        `Cannot create explanation with missing outcome event ${input.outcomeEventId}`
      );
    }

    validateEventLink('outcome event', outcomeEvent, turn);
  }

  db.prepare(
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
  ).run(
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

  const row = db
    .prepare(
      `SELECT
           ${EXPLANATION_COLUMNS}
         FROM turn_explanations
         WHERE event_log_id = ?`
    )
    .get(input.eventId) as ExplanationRow | undefined;

  if (!row) {
    throw new Error(`Failed to load explanation for event ${input.eventId}`);
  }

  return hydrateOwnerAuditEntry(row);
}
