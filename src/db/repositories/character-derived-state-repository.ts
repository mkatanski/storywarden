import type {
  AdvancementState,
  DerivedOutputDocument
} from '../../capabilities/types.js';
import type { GameDb } from '../database.js';

type CharacterDerivedStateRow = {
  characterId: string;
  advancementStateJson: string;
  derivedOutputDocumentJson: string;
};

export function createCharacterDerivedStateRepository(db: GameDb) {
  return {
    upsert(input: {
      characterId: string;
      advancementState: AdvancementState;
      document: DerivedOutputDocument;
    }) {
      db.prepare(
        `
          INSERT INTO character_derived_state_documents (
            character_id,
            advancement_state_json,
            derived_output_document_json
          ) VALUES (
            @characterId,
            @advancementStateJson,
            @derivedOutputDocumentJson
          )
          ON CONFLICT(character_id) DO UPDATE SET
            advancement_state_json = excluded.advancement_state_json,
            derived_output_document_json = excluded.derived_output_document_json,
            updated_at = CURRENT_TIMESTAMP
        `
      ).run({
        characterId: input.characterId,
        advancementStateJson: JSON.stringify(input.advancementState),
        derivedOutputDocumentJson: JSON.stringify(input.document)
      });
    },
    get(characterId: string) {
      const row = db
        .prepare(
          `
            SELECT
              character_id AS characterId,
              advancement_state_json AS advancementStateJson,
              derived_output_document_json AS derivedOutputDocumentJson
            FROM character_derived_state_documents
            WHERE character_id = ?
          `
        )
        .get(characterId) as CharacterDerivedStateRow | undefined;

      if (!row) {
        return null;
      }

      return {
        characterId: row.characterId,
        advancementState: JSON.parse(row.advancementStateJson) as AdvancementState,
        document: JSON.parse(row.derivedOutputDocumentJson) as DerivedOutputDocument
      };
    }
  };
}
