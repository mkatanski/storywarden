import { z } from 'zod';
import { type OwnerAuditEntry } from '../../../domain/audit.types';
import { visibilitySchema } from '@storywarden/shared/domain';

/** A `turn_explanations` row selected with `EXPLANATION_COLUMNS`. */
export const explanationRowSchema = z.object({
  explanationRef: z.string(),
  eventId: z.number().int(),
  turnId: z.string(),
  policyVersionId: z.number().int(),
  // NULL is reported by `parseStateIdsJson` with the malformed-column error.
  stateIdsJson: z.string().nullable(),
  visibility: visibilitySchema,
  decisionKind: z.string(),
  summary: z.string(),
  outcomeEventId: z.number().int().nullable(),
  createdAt: z.string()
});

export type ExplanationRow = z.infer<typeof explanationRowSchema>;

export const EXPLANATION_COLUMNS = `
  explanation_ref AS explanationRef,
  event_log_id AS eventId,
  turn_explanations.turn_id AS turnId,
  turn_explanations.policy_version_id AS policyVersionId,
  turn_explanations.state_ids_json AS stateIdsJson,
  turn_explanations.visibility AS visibility,
  turn_explanations.decision_kind AS decisionKind,
  turn_explanations.summary AS summary,
  turn_explanations.outcome_event_id AS outcomeEventId,
  turn_explanations.created_at AS createdAt
`;

function parseStateIdsJson(stateIdsJson: string | null): string[] {
  if (stateIdsJson === null) {
    throw new Error('Malformed turn_explanations.state_ids_json: expected JSON array of strings');
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(stateIdsJson);
  } catch {
    throw new Error(`Malformed turn_explanations.state_ids_json: expected JSON array of strings`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`Malformed turn_explanations.state_ids_json: expected JSON array of strings`);
  }

  return parsed.map((stateId, index) => {
    if (typeof stateId !== 'string' || stateId.trim().length === 0) {
      throw new Error(
        `Malformed turn_explanations.state_ids_json: stateIds[${index}] must be a non-empty string`
      );
    }

    return stateId;
  });
}

export function hydrateOwnerAuditEntry(row: ExplanationRow): OwnerAuditEntry {
  return {
    explanationRef: row.explanationRef,
    eventId: row.eventId,
    turnId: row.turnId,
    policyVersionId: row.policyVersionId,
    stateIds: parseStateIdsJson(row.stateIdsJson),
    visibility: row.visibility,
    decisionKind: row.decisionKind,
    summary: row.summary,
    outcomeEventId: row.outcomeEventId,
    createdAt: row.createdAt
  };
}
