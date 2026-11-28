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
  runtimeSubjectResourceStates,
  selectRow,
  selectRows
} from '@storywarden/core/database';
import type { RuntimeSubjectResourceStateRow } from '../../domain/runtime-subject-state.types';
import {
  RuntimeSubjectResourceRepository,
  type UpsertRuntimeSubjectResourceInput
} from '../../application/ports/runtime-subject-resource.repository';

const resourceStateSqlRow = {
  label: 'runtime subject resource',
  row: z.object({
    subjectKind: runtimeSubjectKindSchema,
    subjectId: z.string(),
    resourceId: z.string(),
    currentValue: z.number().int(),
    maxValue: z.number().int(),
    visibility: visibilitySchema,
    createdAt: z.string(),
    updatedAt: z.string()
  })
};

type RuntimeSubjectResourceStateSqlRow = z.infer<typeof resourceStateSqlRow.row>;

const RESOURCE_STATE_COLUMNS = {
  subjectKind: runtimeSubjectResourceStates.subjectKind,
  subjectId: runtimeSubjectResourceStates.subjectId,
  resourceId: runtimeSubjectResourceStates.resourceId,
  currentValue: runtimeSubjectResourceStates.currentValue,
  maxValue: runtimeSubjectResourceStates.maxValue,
  visibility: runtimeSubjectResourceStates.visibility,
  createdAt: runtimeSubjectResourceStates.createdAt,
  updatedAt: runtimeSubjectResourceStates.updatedAt
};

function hydrateRow(row: RuntimeSubjectResourceStateSqlRow): RuntimeSubjectResourceStateRow {
  return {
    subject: {
      kind: row.subjectKind,
      id: row.subjectId
    },
    resourceId: row.resourceId,
    currentValue: row.currentValue,
    maxValue: row.maxValue,
    visibility: row.visibility,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

/** The rows of one runtime subject. */
function ofSubject(subject: RuntimeSubjectRef) {
  return and(
    eq(runtimeSubjectResourceStates.subjectKind, subject.kind),
    eq(runtimeSubjectResourceStates.subjectId, subject.id)
  );
}

/** The resource states in `runtime_subject_resource_states`, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleRuntimeSubjectResourceRepository extends RuntimeSubjectResourceRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override upsert(input: UpsertRuntimeSubjectResourceInput): void {
    runStatement(
      this.db
        .insert(runtimeSubjectResourceStates)
        .values({
          subjectKind: input.subject.kind,
          subjectId: input.subject.id,
          resourceId: input.resourceId,
          currentValue: input.currentValue,
          maxValue: input.maxValue,
          visibility: input.visibility
        })
        .onConflictDoUpdate({
          target: [
            runtimeSubjectResourceStates.subjectKind,
            runtimeSubjectResourceStates.subjectId,
            runtimeSubjectResourceStates.resourceId
          ],
          set: {
            currentValue: sql`excluded.current_value`,
            maxValue: sql`excluded.max_value`,
            visibility: sql`excluded.visibility`,
            updatedAt: sql`CURRENT_TIMESTAMP`
          }
        })
    );
  }

  override get(
    subject: RuntimeSubjectRef,
    resourceId: string
  ): RuntimeSubjectResourceStateRow | null {
    const row = selectRow(
      this.db
        .select(RESOURCE_STATE_COLUMNS)
        .from(runtimeSubjectResourceStates)
        .where(and(ofSubject(subject), eq(runtimeSubjectResourceStates.resourceId, resourceId))),
      resourceStateSqlRow
    );

    return row ? hydrateRow(row) : null;
  }

  override listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectResourceStateRow[] {
    return selectRows(
      this.db
        .select(RESOURCE_STATE_COLUMNS)
        .from(runtimeSubjectResourceStates)
        .where(ofSubject(subject))
        .orderBy(runtimeSubjectResourceStates.resourceId),
      resourceStateSqlRow
    ).map(hydrateRow);
  }

  override deleteBySubject(subject: RuntimeSubjectRef): void {
    runStatement(this.db.delete(runtimeSubjectResourceStates).where(ofSubject(subject)));
  }
}
