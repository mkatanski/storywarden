import { z } from 'zod';
import { visibilitySchema, type Visibility } from '#shared/visibility.js';
import { runtimeSubjectKindSchema, type RuntimeSubjectRef } from '../runtime-subject.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

export type RuntimeSubjectResourceStateRow = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
};

/** Input of `RuntimeSubjectResourceRepository.upsert`. */
export type UpsertRuntimeSubjectResourceInput = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
};

/** The current and maximum value of each resource of each runtime subject, with its visibility. */
export interface RuntimeSubjectResourceRepository {
  /** Inserts the subject's resource row, or replaces its values and visibility. */
  upsert(input: UpsertRuntimeSubjectResourceInput): void;
  get(subject: RuntimeSubjectRef, resourceId: string): RuntimeSubjectResourceStateRow | null;
  /** Ordered by resource id. */
  listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectResourceStateRow[];
  deleteBySubject(subject: RuntimeSubjectRef): void;
}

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

export class SqliteRuntimeSubjectResourceRepository implements RuntimeSubjectResourceRepository {
  private readonly selectOne: RowQuery<RuntimeSubjectResourceStateSqlRow>;
  private readonly selectBySubject: RowQuery<RuntimeSubjectResourceStateSqlRow>;

  constructor(private readonly db: GameDb) {
    this.selectOne = prepareRowQuery(db, {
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
    this.selectBySubject = prepareRowQuery(db, {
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

  upsert(input: UpsertRuntimeSubjectResourceInput): void {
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

  get(subject: RuntimeSubjectRef, resourceId: string): RuntimeSubjectResourceStateRow | null {
    const row = this.selectOne.get(subject.kind, subject.id, resourceId);

    return row ? hydrateRow(row) : null;
  }

  listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectResourceStateRow[] {
    return this.selectBySubject.all(subject.kind, subject.id).map(hydrateRow);
  }

  deleteBySubject(subject: RuntimeSubjectRef): void {
    this.db
      .prepare(
        `DELETE FROM runtime_subject_resource_states
         WHERE subject_kind = ? AND subject_id = ?`
      )
      .run(subject.kind, subject.id);
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createRuntimeSubjectResourceRepository(
  db: GameDb
): RuntimeSubjectResourceRepository {
  return new SqliteRuntimeSubjectResourceRepository(db);
}
