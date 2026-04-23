import type { Visibility } from '../../audit/types.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { GameDb } from '../database.js';

export type RuntimeSubjectResourceStateRow = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
};

type RuntimeSubjectResourceStateSqlRow = {
  subjectKind: RuntimeSubjectRef['kind'];
  subjectId: string;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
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

export function createRuntimeSubjectResourceRepository(db: GameDb) {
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
      const row = db
        .prepare(
          `SELECT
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
        )
        .get(subject.kind, subject.id, resourceId) as RuntimeSubjectResourceStateSqlRow | undefined;

      return row ? hydrateRow(row) : null;
    },
    listBySubject(subject: RuntimeSubjectRef) {
      const rows = db
        .prepare(
          `SELECT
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
        )
        .all(subject.kind, subject.id) as RuntimeSubjectResourceStateSqlRow[];

      return rows.map(hydrateRow);
    },
    deleteBySubject(subject: RuntimeSubjectRef) {
      db.prepare(
        `DELETE FROM runtime_subject_resource_states
         WHERE subject_kind = ? AND subject_id = ?`
      ).run(subject.kind, subject.id);
    }
  };
}
