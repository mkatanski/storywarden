import type { GameDb } from '../../database.js';
import { hydrateRow, type CharacterEffectStateSqlRow } from './rows.js';

export function getCharacterEffect(db: GameDb, id: string) {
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
}

export function listCharacterEffects(db: GameDb, characterId: string) {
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
}

export function listActiveCharacterEffects(db: GameDb, characterId: string) {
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
}
