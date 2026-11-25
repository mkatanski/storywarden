import type { Visibility } from '../../audit/types.js';
import type { GameDb } from '../database.js';

export type PendingNarrativeInfluenceRow = {
  explanationRef: string;
  turnId: string;
  policyVersionId: number;
  stateIds: string[];
  visibility: Visibility;
  decisionKind: 'narrative_influence';
  summary: string;
  createdAt: string;
};

export type FinalizablePendingNarrativeInfluenceRow = PendingNarrativeInfluenceRow & {
  outcomeEventId: number;
};

function parseStateIdsJson(stateIdsJson: string): string[] {
  let parsed: unknown;

  try {
    parsed = JSON.parse(stateIdsJson) as unknown;
  } catch {
    throw new Error(
      'Malformed pending_narrative_influences.state_ids_json: expected JSON array of strings'
    );
  }

  if (!Array.isArray(parsed)) {
    throw new Error(
      'Malformed pending_narrative_influences.state_ids_json: expected JSON array of strings'
    );
  }

  return parsed.map((stateId, index) => {
    if (typeof stateId !== 'string' || stateId.trim().length === 0) {
      throw new Error(
        `Malformed pending_narrative_influences.state_ids_json: stateIds[${index}] must be a non-empty string`
      );
    }

    return stateId;
  });
}

const PENDING_COLUMNS = `
  explanation_ref AS explanationRef,
  turn_id AS turnId,
  policy_version_id AS policyVersionId,
  state_ids_json AS stateIdsJson,
  visibility AS visibility,
  decision_kind AS decisionKind,
  summary AS summary,
  created_at AS createdAt
`;

function hydratePendingRow(row: {
  explanationRef: string;
  turnId: string;
  policyVersionId: number;
  stateIdsJson: string;
  visibility: Visibility;
  decisionKind: 'narrative_influence';
  summary: string;
  createdAt: string;
}): PendingNarrativeInfluenceRow {
  return {
    explanationRef: row.explanationRef,
    turnId: row.turnId,
    policyVersionId: row.policyVersionId,
    stateIds: parseStateIdsJson(row.stateIdsJson),
    visibility: row.visibility,
    decisionKind: row.decisionKind,
    summary: row.summary,
    createdAt: row.createdAt
  };
}

export function createPendingNarrativeInfluenceRepository(db: GameDb) {
  return {
    enqueue(input: {
      explanationRef: string;
      turnId: string;
      policyVersionId: number;
      stateIds: string[];
      visibility: Visibility;
      summary: string;
    }): PendingNarrativeInfluenceRow {
      db.prepare(
        `INSERT INTO pending_narrative_influences (
           explanation_ref,
           turn_id,
           policy_version_id,
           state_ids_json,
           visibility,
           decision_kind,
           summary
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        input.explanationRef,
        input.turnId,
        input.policyVersionId,
        JSON.stringify(input.stateIds),
        input.visibility,
        'narrative_influence',
        input.summary
      );

      const row = db
        .prepare(
          `SELECT
             ${PENDING_COLUMNS}
           FROM pending_narrative_influences
           WHERE explanation_ref = ?`
        )
        .get(input.explanationRef) as
        | {
            explanationRef: string;
            turnId: string;
            policyVersionId: number;
            stateIdsJson: string;
            visibility: Visibility;
            decisionKind: 'narrative_influence';
            summary: string;
            createdAt: string;
          }
        | undefined;

      if (!row) {
        throw new Error(
          `Failed to load pending narrative influence for explanation ${input.explanationRef}`
        );
      }

      return hydratePendingRow(row);
    },
    listByTurn(turnId: string): PendingNarrativeInfluenceRow[] {
      const rows = db
        .prepare(
          `SELECT
             ${PENDING_COLUMNS}
           FROM pending_narrative_influences
           WHERE turn_id = ?
           ORDER BY created_at ASC,
             explanation_ref ASC`
        )
        .all(turnId) as Array<{
        explanationRef: string;
        turnId: string;
        policyVersionId: number;
        stateIdsJson: string;
        visibility: Visibility;
        decisionKind: 'narrative_influence';
        summary: string;
        createdAt: string;
      }>;

      return rows.map(hydratePendingRow);
    },
    listFinalizableBySession(sessionId: string): FinalizablePendingNarrativeInfluenceRow[] {
      const rows = db
        .prepare(
          `SELECT
             pending_narrative_influences.explanation_ref AS explanationRef,
             pending_narrative_influences.turn_id AS turnId,
             pending_narrative_influences.policy_version_id AS policyVersionId,
             pending_narrative_influences.state_ids_json AS stateIdsJson,
             pending_narrative_influences.visibility AS visibility,
             pending_narrative_influences.decision_kind AS decisionKind,
             pending_narrative_influences.summary AS summary,
             pending_narrative_influences.created_at AS createdAt,
             turns.gm_response_event_id AS outcomeEventId
           FROM pending_narrative_influences
           JOIN turns ON turns.id = pending_narrative_influences.turn_id
           WHERE turns.session_id = ?
             AND turns.gm_response_event_id IS NOT NULL
           ORDER BY turns.sequence ASC,
             pending_narrative_influences.created_at ASC,
             pending_narrative_influences.explanation_ref ASC`
        )
        .all(sessionId) as Array<{
        explanationRef: string;
        turnId: string;
        policyVersionId: number;
        stateIdsJson: string;
        visibility: Visibility;
        decisionKind: 'narrative_influence';
        summary: string;
        createdAt: string;
        outcomeEventId: number;
      }>;

      return rows.map((row) => ({
        ...hydratePendingRow(row),
        outcomeEventId: row.outcomeEventId
      }));
    },
    deleteByTurn(turnId: string) {
      return db.prepare('DELETE FROM pending_narrative_influences WHERE turn_id = ?').run(turnId);
    }
  };
}
