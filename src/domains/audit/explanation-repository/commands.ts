import { z } from 'zod';
import type { OwnerAuditEntry } from '../types.js';
import type { Visibility } from '#shared/visibility.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';
import { prepareExplanationEventLinks, validateEventLink } from './event-links.js';
import { EXPLANATION_COLUMNS, explanationRowSchema, hydrateOwnerAuditEntry } from './rows.js';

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

/** The reads `createExplanation` makes, prepared once when the repository is created. */
export function prepareCreateExplanationLookups(db: GameDb) {
  return {
    ...prepareExplanationEventLinks(db),
    existingRef: prepareRowQuery(db, {
      label: 'existing explanation',
      row: explanationRefRowSchema,
      sql: `SELECT explanation_ref AS explanationRef
         FROM turn_explanations
         WHERE event_log_id = ?`
    }),
    storedExplanation: prepareRowQuery(db, {
      label: 'turn explanation',
      row: explanationRowSchema,
      sql: `SELECT
           ${EXPLANATION_COLUMNS}
         FROM turn_explanations
         WHERE event_log_id = ?`
    })
  };
}

export type CreateExplanationLookups = ReturnType<typeof prepareCreateExplanationLookups>;

/**
 * Validates the turn and event links, inserts the explanation and reads it back. Runs inside the
 * transaction that `createExplanationRepository` wraps it in.
 */
export function createExplanation(
  db: GameDb,
  lookups: CreateExplanationLookups,
  input: CreateExplanationInput
): OwnerAuditEntry {
  const turn = lookups.getTurn(input.turnId);

  if (!turn) {
    throw new Error(`Cannot create explanation for missing turn ${input.turnId}`);
  }

  if (turn.policyVersionId !== input.policyVersionId) {
    throw new Error(
      `Cannot create explanation for turn ${input.turnId} with policy version ${input.policyVersionId}`
    );
  }

  const event = lookups.getEvent(input.eventId);

  if (!event) {
    throw new Error(`Cannot create explanation for missing event ${input.eventId}`);
  }

  validateEventLink('event', event, turn);

  const existing = lookups.existingRef.get(input.eventId);

  if (existing) {
    throw new Error(
      `Cannot create duplicate explanation for event ${input.eventId}; existing explanation is ${existing.explanationRef}`
    );
  }

  if (input.outcomeEventId !== undefined && input.outcomeEventId !== null) {
    const outcomeEvent = lookups.getEvent(input.outcomeEventId);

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

  const row = lookups.storedExplanation.get(input.eventId);

  if (!row) {
    throw new Error(`Failed to load explanation for event ${input.eventId}`);
  }

  return hydrateOwnerAuditEntry(row);
}
