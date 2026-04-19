import type { Visibility } from '../../audit/types.js';
import type { GameDb } from '../database.js';

export type CharacterResourceStateRow = {
  characterId: string;
  resourceId: string;
  currentValue: number;
  maxValue: number;
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
};

export function createCharacterResourceRepository(db: GameDb) {
  return {
    upsert(input: {
      characterId: string;
      resourceId: string;
      currentValue: number;
      maxValue: number;
      visibility: Visibility;
    }) {
      db.prepare(
        `INSERT INTO character_resource_states (
           character_id,
           resource_id,
           current_value,
           max_value,
           visibility
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(character_id, resource_id) DO UPDATE SET
           current_value = excluded.current_value,
           max_value = excluded.max_value,
           visibility = excluded.visibility,
           updated_at = CURRENT_TIMESTAMP`
      ).run(
        input.characterId,
        input.resourceId,
        input.currentValue,
        input.maxValue,
        input.visibility
      );
    },
    get(characterId: string, resourceId: string) {
      const row = db
        .prepare(
          `SELECT
             character_id AS characterId,
             resource_id AS resourceId,
             current_value AS currentValue,
             max_value AS maxValue,
             visibility,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM character_resource_states
           WHERE character_id = ? AND resource_id = ?`
        )
        .get(characterId, resourceId) as CharacterResourceStateRow | undefined;

      return row ?? null;
    },
    listByCharacter(characterId: string) {
      return db
        .prepare(
          `SELECT
             character_id AS characterId,
             resource_id AS resourceId,
             current_value AS currentValue,
             max_value AS maxValue,
             visibility,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM character_resource_states
           WHERE character_id = ?
           ORDER BY resource_id`
        )
        .all(characterId) as CharacterResourceStateRow[];
    }
  };
}
