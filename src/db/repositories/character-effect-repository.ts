import type { Visibility } from '../../audit/types.js';
import type { GameDb } from '../database.js';

export type CharacterEffectStateRow = {
  id: string;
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

export function createCharacterEffectRepository(db: GameDb) {
  return {
    create(input: {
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
    }) {
      db.prepare(
        `INSERT INTO character_effect_states (
           id,
           character_id,
           effect_id,
           status,
           visibility,
           exclusive_slot_key,
           duration_json,
           state_json,
           applied_at,
           ended_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        input.id,
        input.characterId,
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
        `UPDATE character_effect_states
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
        `UPDATE character_effect_states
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
             character_id AS characterId,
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
           FROM character_effect_states
           WHERE id = ?`
        )
        .get(id) as CharacterEffectStateRow | undefined;

      return row ?? null;
    },
    listByCharacter(characterId: string) {
      return db
        .prepare(
          `SELECT
             id,
             character_id AS characterId,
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
           FROM character_effect_states
           WHERE character_id = ?
           ORDER BY applied_at, id`
        )
        .all(characterId) as CharacterEffectStateRow[];
    },
    listActiveByCharacter(characterId: string) {
      return db
        .prepare(
          `SELECT
             id,
             character_id AS characterId,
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
           FROM character_effect_states
           WHERE character_id = ? AND status = 'active'
           ORDER BY applied_at, id`
        )
        .all(characterId) as CharacterEffectStateRow[];
    }
  };
}
