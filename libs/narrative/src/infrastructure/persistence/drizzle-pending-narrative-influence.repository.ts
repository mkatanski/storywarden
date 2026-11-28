import { Injectable } from '@nestjs/common';
import { and, eq, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { visibilitySchema } from '@storywarden/shared/domain';
import {
  DrizzleDatabase,
  pendingNarrativeInfluences,
  runStatement,
  selectRow,
  selectRows,
  turns,
  type DrizzleDb,
  type RunResult
} from '@storywarden/core/database';
import type {
  FinalizablePendingNarrativeInfluenceRow,
  PendingNarrativeInfluenceRow
} from '../../domain/pending-narrative-influence.types';
import {
  PendingNarrativeInfluenceRepository,
  type EnqueuePendingNarrativeInfluenceInput
} from '../../application/ports/pending-narrative-influence.repository';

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

const pendingRow = { label: 'pending narrative influence', row: pendingRowSchema };
const finalizablePendingRow = {
  label: 'finalizable pending narrative influence',
  row: finalizablePendingRowSchema
};

const PENDING_COLUMNS = {
  explanationRef: pendingNarrativeInfluences.explanationRef,
  turnId: pendingNarrativeInfluences.turnId,
  policyVersionId: pendingNarrativeInfluences.policyVersionId,
  stateIdsJson: pendingNarrativeInfluences.stateIdsJson,
  visibility: pendingNarrativeInfluences.visibility,
  decisionKind: pendingNarrativeInfluences.decisionKind,
  summary: pendingNarrativeInfluences.summary,
  createdAt: pendingNarrativeInfluences.createdAt
};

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

/**
 * The pending influences in the `pending_narrative_influences` table, on the Drizzle client
 * `DatabaseModule` provides. The finalizable ones are read through their turn's row in `turns`,
 * which this class never writes.
 */
@Injectable()
export class DrizzlePendingNarrativeInfluenceRepository extends PendingNarrativeInfluenceRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override enqueue(input: EnqueuePendingNarrativeInfluenceInput): PendingNarrativeInfluenceRow {
    runStatement(
      this.db.insert(pendingNarrativeInfluences).values({
        explanationRef: input.explanationRef,
        turnId: input.turnId,
        policyVersionId: input.policyVersionId,
        stateIdsJson: JSON.stringify(input.stateIds),
        visibility: input.visibility,
        decisionKind: 'narrative_influence',
        summary: input.summary
      })
    );

    const row = selectRow(
      this.db
        .select(PENDING_COLUMNS)
        .from(pendingNarrativeInfluences)
        .where(eq(pendingNarrativeInfluences.explanationRef, input.explanationRef)),
      pendingRow
    );

    if (!row) {
      throw new Error(
        `Failed to load pending narrative influence for explanation ${input.explanationRef}`
      );
    }

    return hydratePendingRow(row);
  }

  override listByTurn(turnId: string): PendingNarrativeInfluenceRow[] {
    return selectRows(
      this.db
        .select(PENDING_COLUMNS)
        .from(pendingNarrativeInfluences)
        .where(eq(pendingNarrativeInfluences.turnId, turnId))
        .orderBy(pendingNarrativeInfluences.createdAt, pendingNarrativeInfluences.explanationRef),
      pendingRow
    ).map(hydratePendingRow);
  }

  override listFinalizableBySession(sessionId: string): FinalizablePendingNarrativeInfluenceRow[] {
    const rows = selectRows(
      this.db
        .select({ ...PENDING_COLUMNS, outcomeEventId: turns.gmResponseEventId })
        .from(pendingNarrativeInfluences)
        .innerJoin(turns, eq(turns.id, pendingNarrativeInfluences.turnId))
        .where(and(eq(turns.sessionId, sessionId), isNotNull(turns.gmResponseEventId)))
        .orderBy(
          turns.sequence,
          pendingNarrativeInfluences.createdAt,
          pendingNarrativeInfluences.explanationRef
        ),
      finalizablePendingRow
    );

    return rows.map((row) => ({
      ...hydratePendingRow(row),
      outcomeEventId: row.outcomeEventId
    }));
  }

  override deleteByTurn(turnId: string): RunResult {
    return runStatement(
      this.db
        .delete(pendingNarrativeInfluences)
        .where(eq(pendingNarrativeInfluences.turnId, turnId))
    );
  }
}
