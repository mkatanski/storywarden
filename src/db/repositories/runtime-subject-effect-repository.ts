import type { Visibility } from '../../audit/types.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { GameDb } from '../database.js';

export type RuntimeSubjectEffectStateRow = {
  id: string;
  subject: RuntimeSubjectRef;
  effectId: string;
  status: 'active' | 'expired' | 'removed' | 'superseded';
  visibility: Visibility;
  exclusiveSlotKey: string | null;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type RuntimeSubjectEffectStateSqlRow = {
  id: string;
  subjectKind: RuntimeSubjectRef['kind'];
  subjectId: string;
  effectId: string;
  status: RuntimeSubjectEffectStateRow['status'];
  visibility: Visibility;
  exclusiveSlotKey: string | null;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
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

export function createRuntimeSubjectEffectRepository(db: GameDb) {
  return {
    create(input: {
      id: string;
      subject: RuntimeSubjectRef;
      effectId: string;
      status: RuntimeSubjectEffectStateRow['status'];
      visibility: Visibility;
      exclusiveSlotKey?: string;
      durationJson: string;
      stateJson: string;
      appliedAt: string;
      endedAt?: string | null;
    }) {
      db.prepare(
        `INSERT INTO runtime_subject_effect_states (
           id,
           subject_kind,
           subject_id,
           effect_id,
           status,
           visibility,
           exclusive_slot_key,
           duration_json,
           state_json,
           applied_at,
           ended_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        input.id,
        input.subject.kind,
        input.subject.id,
        input.effectId,
        input.status,
        input.visibility,
        input.exclusiveSlotKey ?? null,
        input.durationJson,
        input.stateJson,
        input.appliedAt,
        input.endedAt ?? null
      );
    },
    updateStatus(input: {
      id: string;
      status: RuntimeSubjectEffectStateRow['status'];
      endedAt?: string | null;
    }) {
      db.prepare(
        `UPDATE runtime_subject_effect_states
         SET status = ?,
             ended_at = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(input.status, input.endedAt ?? null, input.id);
    },
    updateDuration(input: {
      id: string;
      durationJson: string;
    }) {
      db.prepare(
        `UPDATE runtime_subject_effect_states
         SET duration_json = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(input.durationJson, input.id);
    },
    get(id: string) {
      const row = db
        .prepare(
          `SELECT
             id,
             subject_kind AS subjectKind,
             subject_id AS subjectId,
             effect_id AS effectId,
             status,
             visibility,
             exclusive_slot_key AS exclusiveSlotKey,
             duration_json AS durationJson,
             state_json AS stateJson,
             applied_at AS appliedAt,
             ended_at AS endedAt,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM runtime_subject_effect_states
           WHERE id = ?`
        )
        .get(id) as RuntimeSubjectEffectStateSqlRow | undefined;

      return row ? hydrateRow(row) : null;
    },
    listBySubject(subject: RuntimeSubjectRef) {
      const rows = db
        .prepare(
          `SELECT
             id,
             subject_kind AS subjectKind,
             subject_id AS subjectId,
             effect_id AS effectId,
             status,
             visibility,
             exclusive_slot_key AS exclusiveSlotKey,
             duration_json AS durationJson,
             state_json AS stateJson,
             applied_at AS appliedAt,
             ended_at AS endedAt,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM runtime_subject_effect_states
           WHERE subject_kind = ? AND subject_id = ?
           ORDER BY applied_at, id`
        )
        .all(subject.kind, subject.id) as RuntimeSubjectEffectStateSqlRow[];

      return rows.map(hydrateRow);
    },
    listActiveBySubject(subject: RuntimeSubjectRef) {
      const rows = db
        .prepare(
          `SELECT
             id,
             subject_kind AS subjectKind,
             subject_id AS subjectId,
             effect_id AS effectId,
             status,
             visibility,
             exclusive_slot_key AS exclusiveSlotKey,
             duration_json AS durationJson,
             state_json AS stateJson,
             applied_at AS appliedAt,
             ended_at AS endedAt,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM runtime_subject_effect_states
           WHERE subject_kind = ? AND subject_id = ? AND status = 'active'
           ORDER BY applied_at, id`
        )
        .all(subject.kind, subject.id) as RuntimeSubjectEffectStateSqlRow[];

      return rows.map(hydrateRow);
    },
    deleteBySubject(subject: RuntimeSubjectRef) {
      db.prepare(
        `DELETE FROM runtime_subject_effect_states
         WHERE subject_kind = ? AND subject_id = ?`
      ).run(subject.kind, subject.id);
    }
  };
}
