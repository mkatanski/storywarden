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

const effectStateSqlRowSchema = z.object({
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

/** The effect states in `runtime_subject_effect_states`, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteRuntimeSubjectEffectRepository extends RuntimeSubjectEffectRepository {
  private readonly db: GameDb;
  private readonly selectById: RowQuery<RuntimeSubjectEffectStateSqlRow>;
  private readonly selectBySubject: RowQuery<RuntimeSubjectEffectStateSqlRow>;
  private readonly selectActiveBySubject: RowQuery<RuntimeSubjectEffectStateSqlRow>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectById = prepareRowQuery(this.db, {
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
    this.selectBySubject = prepareRowQuery(this.db, {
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
    this.selectActiveBySubject = prepareRowQuery(this.db, {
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

  override create(input: CreateRuntimeSubjectEffectInput): void {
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

  override updateStatus(input: UpdateRuntimeSubjectEffectStatusInput): void {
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

  override updateDuration(input: UpdateRuntimeSubjectEffectDurationInput): void {
    this.db
      .prepare(
        `UPDATE runtime_subject_effect_states
         SET duration_json = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(input.durationJson, input.id);
  }

  override get(id: string): RuntimeSubjectEffectStateRow | null {
    const row = this.selectById.get(id);

    return row ? hydrateRow(row) : null;
  }

  override listBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[] {
    return this.selectBySubject.all(subject.kind, subject.id).map(hydrateRow);
  }

  override listActiveBySubject(subject: RuntimeSubjectRef): RuntimeSubjectEffectStateRow[] {
    return this.selectActiveBySubject.all(subject.kind, subject.id).map(hydrateRow);
  }

  override deleteBySubject(subject: RuntimeSubjectRef): void {
    this.db
      .prepare(
        `DELETE FROM runtime_subject_effect_states
         WHERE subject_kind = ? AND subject_id = ?`
      )
      .run(subject.kind, subject.id);
  }
}
