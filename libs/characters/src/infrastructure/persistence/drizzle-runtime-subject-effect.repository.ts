import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import {
  visibilitySchema,
  runtimeSubjectKindSchema,
  type RuntimeSubjectRef
} from '@storywarden/shared/domain';
import {
  DrizzleDatabase,
  type DrizzleDb,
  runStatement,
  runtimeSubjectEffectStates,
  selectRow,
  selectRows
} from '@storywarden/core/database';
import {
  runtimeSubjectEffectStatusSchema,
  type RuntimeSubjectEffectStateRow
} from '../../domain/runtime-subject-state.types';
import {
  RuntimeSubjectEffectRepository,
  type CreateRuntimeSubjectEffectInput,
  type UpdateRuntimeSubjectEffectDurationInput,
  type UpdateRuntimeSubjectEffectStatusInput
} from '../../application/ports/runtime-subject-effect.repository';

const effectStateSqlRow = {
  label: 'runtime subject effect',
  row: z.object({
    id: z.string(),
    subjectKind: runtimeSubjectKindSchema,
    subjectId: z.string(),
    effectId: z.string(),
    status: runtimeSubjectEffectStatusSchema,
    visibility: visibilitySchema,
    exclusiveSlotKey: z.string().nullable(),
    durationJson: z.string(),
    stateJson: z.string(),
    appliedAt: z.string(),
    endedAt: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
};

type RuntimeSubjectEffectStateSqlRow = z.infer<typeof effectStateSqlRow.row>;

const EFFECT_STATE_COLUMNS = {
  id: runtimeSubjectEffectStates.id,
  subjectKind: runtimeSubjectEffectStates.subjectKind,
  subjectId: runtimeSubjectEffectStates.subjectId,
  effectId: runtimeSubjectEffectStates.effectId,
  status: runtimeSubjectEffectStates.status,
  visibility: runtimeSubjectEffectStates.visibility,
  exclusiveSlotKey: runtimeSubjectEffectStates.exclusiveSlotKey,
  durationJson: runtimeSubjectEffectStates.durationJson,
  stateJson: runtimeSubjectEffectStates.stateJson,
  appliedAt: runtimeSubjectEffectStates.appliedAt,
  endedAt: runtimeSubjectEffectStates.endedAt,
  createdAt: runtimeSubjectEffectStates.createdAt,
  updatedAt: runtimeSubjectEffectStates.updatedAt
};

function hydrateRow(row: RuntimeSubjectEffectStateSqlRow): RuntimeSubjectEffectStateRow {
  return {
    id: row.id,
    subject: {
      kind: row.subjectKind,
      id: row.subjectId
    },
    effectId: row.effectId,
    status: row.status,
    visibility: row.visibility,
    exclusiveSlotKey: row.exclusiveSlotKey,
    durationJson: row.durationJson,
    stateJson: row.stateJson,
    appliedAt: row.appliedAt,
    endedAt: row.endedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

/** The rows of one runtime subject. */
function ofSubject(subject: RuntimeSubjectRef) {
  return and(
    eq(runtimeSubjectEffectStates.subjectKind, subject.kind),
    eq(runtimeSubjectEffectStates.subjectId, subject.id)
  );
}

/** The effect states in `runtime_subject_effect_states`, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleRuntimeSubjectEffectRepository extends RuntimeSubjectEffectRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override create(input: CreateRuntimeSubjectEffectInput): void {
    runStatement(
      this.db.insert(runtimeSubjectEffectStates).values({
        id: input.id,
        subjectKind: input.subject.kind,
        subjectId: input.subject.id,
        effectId: input.effectId,
        status: input.status,
        visibility: input.visibility,
        exclusiveSlotKey: input.exclusiveSlotKey ?? null,
        durationJson: input.durationJson,
        stateJson: input.stateJson,
        appliedAt: input.appliedAt,
        endedAt: input.endedAt ?? null
      })
    );
  }

  override updateStatus(input: UpdateRuntimeSubjectEffectStatusInput): void {
    runStatement(
      this.db
        .update(runtimeSubjectEffectStates)
        .set({
          status: input.status,
          // A value left `undefined` would drop the column from the update; `null` clears it.
          endedAt: input.endedAt ?? null,
          updatedAt: sql`CURRENT_TIMESTAMP`
        })
        .where(eq(runtimeSubjectEffectStates.id, input.id))
    );
  }

  override updateDuration(input: UpdateRuntimeSubjectEffectDurationInput): void {
    runStatement(
      this.db
        .update(runtimeSubjectEffectStates)
        .set({
          durationJson: input.durationJson,
          updatedAt: sql`CURRENT_TIMESTAMP`
        })
        .where(eq(runtimeSubjectEffectStates.id, input.id))
    );
  }

  override get(id: string): RuntimeSubjectEffectStateRow | null {
    const row = selectRow(
      this.db
        .select(EFFECT_STATE_COLUMNS)
        .from(runtimeSubjectEffectStates)
        .where(eq(runtimeSubjectEffectStates.id, id)),
      effectStateSqlRow
    );

    return row ? hydrateRow(row) : null;
  }

  override listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[] {
    return selectRows(
      this.db
        .select(EFFECT_STATE_COLUMNS)
        .from(runtimeSubjectEffectStates)
        .where(ofSubject(subject))
        .orderBy(runtimeSubjectEffectStates.appliedAt, runtimeSubjectEffectStates.id),
      effectStateSqlRow
    ).map(hydrateRow);
  }

  override listActiveBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[] {
    return selectRows(
      this.db
        .select(EFFECT_STATE_COLUMNS)
        .from(runtimeSubjectEffectStates)
        .where(and(ofSubject(subject), eq(runtimeSubjectEffectStates.status, 'active')))
        .orderBy(runtimeSubjectEffectStates.appliedAt, runtimeSubjectEffectStates.id),
      effectStateSqlRow
    ).map(hydrateRow);
  }

  override deleteBySubject(subject: RuntimeSubjectRef): void {
    runStatement(this.db.delete(runtimeSubjectEffectStates).where(ofSubject(subject)));
  }
}
