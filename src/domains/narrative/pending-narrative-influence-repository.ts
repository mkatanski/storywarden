import { z } from 'zod';
import { visibilitySchema, type Visibility } from '#shared/visibility.js';
import type { GameDb, RunResult } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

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

export type EnqueuePendingNarrativeInfluenceInput = {
  explanationRef: string;
  turnId: string;
  policyVersionId: number;
  stateIds: string[];
  visibility: Visibility;
  summary: string;
};

/**
 * Narrative influences recorded during a turn, waiting for the turn's GM response before they
 * are finalized into explanations. Each one is keyed by its explanation ref.
 */
export interface PendingNarrativeInfluenceRepository {
  /** Stores the influence and returns it as read back. */
  enqueue(input: EnqueuePendingNarrativeInfluenceInput): PendingNarrativeInfluenceRow;
  /** Oldest first, then by explanation ref. */
  listByTurn(turnId: string): PendingNarrativeInfluenceRow[];
  /**
   * The influences of the session's turns that have a GM response event, with that event's id,
   * in turn order.
   */
  listFinalizableBySession(sessionId: string): FinalizablePendingNarrativeInfluenceRow[];
  deleteByTurn(turnId: string): RunResult;
}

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

type PendingRow = z.infer<typeof pendingRowSchema>;
type FinalizablePendingRow = z.infer<typeof finalizablePendingRowSchema>;

function hydratePendingRow(row: PendingRow): PendingNarrativeInfluenceRow {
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

export class SqlitePendingNarrativeInfluenceRepository implements PendingNarrativeInfluenceRepository {
  private readonly selectByRef: RowQuery<PendingRow>;
  private readonly selectByTurn: RowQuery<PendingRow>;
  private readonly selectFinalizableBySession: RowQuery<FinalizablePendingRow>;

  constructor(private readonly db: GameDb) {
    this.selectByRef = prepareRowQuery(db, {
      label: 'pending narrative influence',
      row: pendingRowSchema,
      sql: `SELECT
             ${PENDING_COLUMNS}
           FROM pending_narrative_influences
           WHERE explanation_ref = ?`
    });
    this.selectByTurn = prepareRowQuery(db, {
      label: 'pending narrative influence',
      row: pendingRowSchema,
      sql: `SELECT
             ${PENDING_COLUMNS}
           FROM pending_narrative_influences
           WHERE turn_id = ?
           ORDER BY created_at ASC,
             explanation_ref ASC`
    });
    this.selectFinalizableBySession = prepareRowQuery(db, {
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
    });
  }

  enqueue(input: EnqueuePendingNarrativeInfluenceInput): PendingNarrativeInfluenceRow {
    this.db
      .prepare(
        `INSERT INTO pending_narrative_influences (
           explanation_ref,
           turn_id,
           policy_version_id,
           state_ids_json,
           visibility,
           decision_kind,
           summary
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.explanationRef,
        input.turnId,
        input.policyVersionId,
        JSON.stringify(input.stateIds),
        input.visibility,
        'narrative_influence',
        input.summary
      );

    const row = this.selectByRef.get(input.explanationRef);

    if (!row) {
      throw new Error(
        `Failed to load pending narrative influence for explanation ${input.explanationRef}`
      );
    }

    return hydratePendingRow(row);
  }

  listByTurn(turnId: string): PendingNarrativeInfluenceRow[] {
    return this.selectByTurn.all(turnId).map(hydratePendingRow);
  }

  listFinalizableBySession(sessionId: string): FinalizablePendingNarrativeInfluenceRow[] {
    const rows = this.selectFinalizableBySession.all(sessionId);

    return rows.map((row) => ({
      ...hydratePendingRow(row),
      outcomeEventId: row.outcomeEventId
    }));
  }

  deleteByTurn(turnId: string): RunResult {
    return this.db
      .prepare('DELETE FROM pending_narrative_influences WHERE turn_id = ?')
      .run(turnId);
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createPendingNarrativeInfluenceRepository(
  db: GameDb
): PendingNarrativeInfluenceRepository {
  return new SqlitePendingNarrativeInfluenceRepository(db);
}
