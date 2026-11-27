import { z } from 'zod';
import { visibilitySchema, type Visibility } from '#domains/audit/types.js';
import { runtimeSubjectKindSchema, type RuntimeSubjectRef } from '../runtime-subject.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';

export type RuntimeSubjectResourceStateRow = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
};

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

export function createRuntimeSubjectResourceRepository(db: GameDb) {
  const selectOne = prepareRowQuery(db, {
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
  const selectBySubject = prepareRowQuery(db, {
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

  return {
    upsert(input: {
      subject: RuntimeSubjectRef;
      resourceId: string;
      currentValue: number;
      maxValue: number;
      visibility: Visibility;
    }) {
      db.prepare(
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
      ).run(
        input.subject.kind,
        input.subject.id,
        input.resourceId,
        input.currentValue,
        input.maxValue,
        input.visibility
      );
    },
    get(subject: RuntimeSubjectRef, resourceId: string) {
      const row = selectOne.get(subject.kind, subject.id, resourceId);

      return row ? hydrateRow(row) : null;
    },
    listBySubject(subject: RuntimeSubjectRef) {
      return selectBySubject.all(subject.kind, subject.id).map(hydrateRow);
    },
    deleteBySubject(subject: RuntimeSubjectRef) {
      db.prepare(
        `DELETE FROM runtime_subject_resource_states
         WHERE subject_kind = ? AND subject_id = ?`
      ).run(subject.kind, subject.id);
    }
  };
}
