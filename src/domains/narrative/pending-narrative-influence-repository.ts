import { z } from 'zod';
import { visibilitySchema, type Visibility } from '#domains/audit/types.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';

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
    parsed = JSON.parse(stateIdsJson);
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

const pendingRowSchema = z.object({
  explanationRef: z.string(),
  turnId: z.string(),
  policyVersionId: z.number().int(),
  stateIdsJson: z.string(),
  visibility: visibilitySchema,
  decisionKind: z.literal('narrative_influence'),
  summary: z.string(),
  createdAt: z.string()
});

const finalizablePendingRowSchema = pendingRowSchema.extend({
  outcomeEventId: z.number().int()
});

function hydratePendingRow(row: z.infer<typeof pendingRowSchema>): PendingNarrativeInfluenceRow {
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

function preparePendingQueries(db: GameDb) {
  return {
    selectByRef: prepareRowQuery(db, {
      label: 'pending narrative influence',
      row: pendingRowSchema,
      sql: `SELECT
             ${PENDING_COLUMNS}
           FROM pending_narrative_influences
           WHERE explanation_ref = ?`
    }),
    selectByTurn: prepareRowQuery(db, {
      label: 'pending narrative influence',
      row: pendingRowSchema,
      sql: `SELECT
             ${PENDING_COLUMNS}
           FROM pending_narrative_influences
           WHERE turn_id = ?
           ORDER BY created_at ASC,
             explanation_ref ASC`
    }),
    selectFinalizableBySession: prepareRowQuery(db, {
      label: 'finalizable pending narrative influence',
      row: finalizablePendingRowSchema,
      sql: `SELECT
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
    })
  };
}

export function createPendingNarrativeInfluenceRepository(db: GameDb) {
  const queries = preparePendingQueries(db);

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

      const row = queries.selectByRef.get(input.explanationRef);

      if (!row) {
        throw new Error(
          `Failed to load pending narrative influence for explanation ${input.explanationRef}`
        );
      }

      return hydratePendingRow(row);
    },
    listByTurn(turnId: string): PendingNarrativeInfluenceRow[] {
      return queries.selectByTurn.all(turnId).map(hydratePendingRow);
    },
    listFinalizableBySession(sessionId: string): FinalizablePendingNarrativeInfluenceRow[] {
      const rows = queries.selectFinalizableBySession.all(sessionId);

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
