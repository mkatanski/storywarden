import type { Visibility } from '../../audit/types.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { GameDb } from '../database.js';

export type CharacterEffectStateRow = {
  id: string;
  subject: RuntimeSubjectRef;
  characterId: string;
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

type CharacterEffectStateSqlRow = {
  id: string;
  subjectKind: RuntimeSubjectRef['kind'];
  characterId: string;
  effectId: string;
  status: CharacterEffectStateRow['status'];
  visibility: Visibility;
  exclusiveSlotKey: string | null;
  durationJson: string;
  stateJson: string;
  appliedAt: string;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function assertCharacterSubject(subject: RuntimeSubjectRef) {
  if (subject.kind !== 'character') {
    throw new Error(`Character effect repository does not support subject kind ${subject.kind}`);
  }

  return subject.id;
}

function hydrateRow(row: CharacterEffectStateSqlRow): CharacterEffectStateRow {
  return {
    id: row.id,
    subject: {
      kind: row.subjectKind,
      id: row.characterId
    },
    characterId: row.characterId,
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

export function createCharacterEffectRepository(db: GameDb) {
  return {
    create(
      input:
        | {
            id: string;
            characterId: string;
            effectId: string;
            status: 'active' | 'expired' | 'removed' | 'superseded';
            visibility: Visibility;
            exclusiveSlotKey?: string;
            durationJson: string;
            stateJson: string;
            appliedAt: string;
            endedAt?: string | null;
          }
        | {
            id: string;
            subject: RuntimeSubjectRef;
            effectId: string;
            status: 'active' | 'expired' | 'removed' | 'superseded';
            visibility: Visibility;
            exclusiveSlotKey?: string;
            durationJson: string;
            stateJson: string;
            appliedAt: string;
            endedAt?: string | null;
          }
    ) {
      const characterId =
        'characterId' in input ? input.characterId : assertCharacterSubject(input.subject);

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
         ) VALUES (?, 'character', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        input.id,
        characterId,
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
      status: 'active' | 'expired' | 'removed' | 'superseded';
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
    updateDuration(input: { id: string; durationJson: string }) {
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
             subject_id AS characterId,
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
        .get(id) as CharacterEffectStateSqlRow | undefined;

      return row ? hydrateRow(row) : null;
    },
    listByCharacter(characterId: string) {
      const rows = db
        .prepare(
          `SELECT
             id,
             subject_kind AS subjectKind,
             subject_id AS characterId,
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
           WHERE subject_kind = 'character' AND subject_id = ?
           ORDER BY applied_at, id`
        )
        .all(characterId) as CharacterEffectStateSqlRow[];

      return rows.map(hydrateRow);
    },
    listActiveByCharacter(characterId: string) {
      const rows = db
        .prepare(
          `SELECT
             id,
             subject_kind AS subjectKind,
             subject_id AS characterId,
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
           WHERE subject_kind = 'character' AND subject_id = ? AND status = 'active'
           ORDER BY applied_at, id`
        )
        .all(characterId) as CharacterEffectStateSqlRow[];

      return rows.map(hydrateRow);
    },
    listBySubject(subject: RuntimeSubjectRef) {
      return this.listByCharacter(assertCharacterSubject(subject));
    },
    listActiveBySubject(subject: RuntimeSubjectRef) {
      return this.listActiveByCharacter(assertCharacterSubject(subject));
    }
  };
}
