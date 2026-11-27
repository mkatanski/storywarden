import { z } from 'zod';
import { visibilitySchema, type Visibility } from '#shared/visibility.js';
import { runtimeSubjectKindSchema, type RuntimeSubjectRef } from '../runtime-subject.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const effectStatusSchema = z.enum(['active', 'expired', 'removed', 'superseded']);

/** Where an applied effect is in its life: only `active` effects count. */
export type RuntimeSubjectEffectStatus = z.infer<typeof effectStatusSchema>;

export type RuntimeSubjectEffectStateRow = {
  id: string;
  subject: RuntimeSubjectRef;
  effectId: string;
  status: RuntimeSubjectEffectStatus;
  visibility: Visibility;
  exclusiveSlotKey: string | null;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Input of `RuntimeSubjectEffectRepository.create`. */
export type CreateRuntimeSubjectEffectInput = {
  id: string;
  subject: RuntimeSubjectRef;
  effectId: string;
  status: RuntimeSubjectEffectStatus;
  visibility: Visibility;
  exclusiveSlotKey?: string;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt?: string | null;
};

/** Input of `RuntimeSubjectEffectRepository.updateStatus`. */
export type UpdateRuntimeSubjectEffectStatusInput = {
  id: string;
  status: RuntimeSubjectEffectStatus;
  endedAt?: string | null;
};

/** Input of `RuntimeSubjectEffectRepository.updateDuration`. */
export type UpdateRuntimeSubjectEffectDurationInput = {
  id: string;
  durationJson: string;
};

/**
 * Every effect applied to a runtime subject, active or ended, with its runtime duration and state
 * as JSON.
 */
export interface RuntimeSubjectEffectRepository {
  create(input: CreateRuntimeSubjectEffectInput): void;
  updateStatus(input: UpdateRuntimeSubjectEffectStatusInput): void;
  updateDuration(input: UpdateRuntimeSubjectEffectDurationInput): void;
  get(id: string): RuntimeSubjectEffectStateRow | null;
  /** Ordered by application time, then id. */
  listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[];
  /** The subject's `active` effects, ordered by application time, then id. */
  listActiveBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[];
  deleteBySubject(subject: RuntimeSubjectRef): void;
}

const effectStateSqlRowSchema = z.object({
  id: z.string(),
  subjectKind: runtimeSubjectKindSchema,
  subjectId: z.string(),
  effectId: z.string(),
  status: effectStatusSchema,
  visibility: visibilitySchema,
  exclusiveSlotKey: z.string().nullable(),
  durationJson: z.string(),
  stateJson: z.string(),
  appliedAt: z.string(),
  endedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
});

type RuntimeSubjectEffectStateSqlRow = z.infer<typeof effectStateSqlRowSchema>;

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

export class SqliteRuntimeSubjectEffectRepository implements RuntimeSubjectEffectRepository {
  private readonly selectById: RowQuery<RuntimeSubjectEffectStateSqlRow>;
  private readonly selectBySubject: RowQuery<RuntimeSubjectEffectStateSqlRow>;
  private readonly selectActiveBySubject: RowQuery<RuntimeSubjectEffectStateSqlRow>;

  constructor(private readonly db: GameDb) {
    this.selectById = prepareRowQuery(db, {
      label: 'runtime subject effect',
      row: effectStateSqlRowSchema,
      sql: `SELECT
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
    });
    this.selectBySubject = prepareRowQuery(db, {
      label: 'runtime subject effect',
      row: effectStateSqlRowSchema,
      sql: `SELECT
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
    });
    this.selectActiveBySubject = prepareRowQuery(db, {
      label: 'runtime subject effect',
      row: effectStateSqlRowSchema,
      sql: `SELECT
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
    });
  }

  create(input: CreateRuntimeSubjectEffectInput): void {
    this.db
      .prepare(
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
      )
      .run(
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
  }

  updateStatus(input: UpdateRuntimeSubjectEffectStatusInput): void {
    this.db
      .prepare(
        `UPDATE runtime_subject_effect_states
         SET status = ?,
             ended_at = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(input.status, input.endedAt ?? null, input.id);
  }

  updateDuration(input: UpdateRuntimeSubjectEffectDurationInput): void {
    this.db
      .prepare(
        `UPDATE runtime_subject_effect_states
         SET duration_json = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(input.durationJson, input.id);
  }

  get(id: string): RuntimeSubjectEffectStateRow | null {
    const row = this.selectById.get(id);

    return row ? hydrateRow(row) : null;
  }

  listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[] {
    return this.selectBySubject.all(subject.kind, subject.id).map(hydrateRow);
  }

  listActiveBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[] {
    return this.selectActiveBySubject.all(subject.kind, subject.id).map(hydrateRow);
  }

  deleteBySubject(subject: RuntimeSubjectRef): void {
    this.db
      .prepare(
        `DELETE FROM runtime_subject_effect_states
         WHERE subject_kind = ? AND subject_id = ?`
      )
      .run(subject.kind, subject.id);
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createRuntimeSubjectEffectRepository(db: GameDb): RuntimeSubjectEffectRepository {
  return new SqliteRuntimeSubjectEffectRepository(db);
}
