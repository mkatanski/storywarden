import type { OwnerAuditEntry, Visibility } from '../../../audit/types.js';

/** A `turn_explanations` row selected with `EXPLANATION_COLUMNS`. */
export type ExplanationRow = {
  explanationRef: string;
  eventId: number;
  turnId: string;
  policyVersionId: number;
  stateIdsJson: string | null;
  visibility: Visibility;
  decisionKind: string;
  summary: string;
  outcomeEventId: number | null;
  createdAt: string;
};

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
    parsed = JSON.parse(stateIdsJson) as unknown;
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
