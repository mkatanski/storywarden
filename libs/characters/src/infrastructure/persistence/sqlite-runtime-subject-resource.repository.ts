import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import {
  visibilitySchema,
  runtimeSubjectKindSchema,
  type RuntimeSubjectRef
} from '@storywarden/shared/domain';
import {
  GameDatabase,
  type GameDb,
  prepareRowQuery,
  type RowQuery
} from '@storywarden/core/database';
import type { RuntimeSubjectResourceStateRow } from '../../domain/runtime-subject-state.types';
import {
  RuntimeSubjectResourceRepository,
  type UpsertRuntimeSubjectResourceInput
} from '../../application/ports/runtime-subject-resource.repository';

const resourceStateSqlRowSchema = z.object({
  subjectKind: runtimeSubjectKindSchema,
  subjectId: z.string(),
  resourceId: z.string(),
  currentValue: z.number().int(),
  maxValue: z.number().int(),
  visibility: visibilitySchema,
  createdAt: z.string(),
  updatedAt: z.string()
});

type RuntimeSubjectResourceStateSqlRow = z.infer<typeof resourceStateSqlRowSchema>;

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

/** The resource states in `runtime_subject_resource_states`, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteRuntimeSubjectResourceRepository extends RuntimeSubjectResourceRepository {
  private readonly db: GameDb;
  private readonly selectOne: RowQuery<RuntimeSubjectResourceStateSqlRow>;
  private readonly selectBySubject: RowQuery<RuntimeSubjectResourceStateSqlRow>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectOne = prepareRowQuery(this.db, {
      label: 'runtime subject resource',
      row: resourceStateSqlRowSchema,
      sql: `SELECT
             subject_kind AS subjectKind,
             subject_id AS subjectId,
             resource_id AS resourceId,
             current_value AS currentValue,
             max_value AS maxValue,
             visibility,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM runtime_subject_resource_states
           WHERE subject_kind = ? AND subject_id = ? AND resource_id = ?`
    });
    this.selectBySubject = prepareRowQuery(this.db, {
      label: 'runtime subject resource',
      row: resourceStateSqlRowSchema,
      sql: `SELECT
             subject_kind AS subjectKind,
             subject_id AS subjectId,
             resource_id AS resourceId,
             current_value AS currentValue,
             max_value AS maxValue,
             visibility,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM runtime_subject_resource_states
           WHERE subject_kind = ? AND subject_id = ?
           ORDER BY resource_id`
    });
  }

  override upsert(input: UpsertRuntimeSubjectResourceInput): void {
    this.db
      .prepare(
        `INSERT INTO runtime_subject_resource_states (
           subject_kind,
           subject_id,
           resource_id,
           current_value,
           max_value,
           visibility
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(subject_kind, subject_id, resource_id) DO UPDATE SET
           current_value = excluded.current_value,
           max_value = excluded.max_value,
           visibility = excluded.visibility,
           updated_at = CURRENT_TIMESTAMP`
      )
      .run(
        input.subject.kind,
        input.subject.id,
        input.resourceId,
        input.currentValue,
        input.maxValue,
        input.visibility
      );
  }

  override get(
    subject: RuntimeSubjectRef,
    resourceId: string
  ): RuntimeSubjectResourceStateRow | null {
    const row = this.selectOne.get(subject.kind, subject.id, resourceId);

    return row ? hydrateRow(row) : null;
  }

  override listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectResourceStateRow[] {
    return this.selectBySubject.all(subject.kind, subject.id).map(hydrateRow);
  }

  override deleteBySubject(subject: RuntimeSubjectRef): void {
    this.db
      .prepare(
        `DELETE FROM runtime_subject_resource_states
         WHERE subject_kind = ? AND subject_id = ?`
      )
      .run(subject.kind, subject.id);
  }
}
