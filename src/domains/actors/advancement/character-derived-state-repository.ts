import { z } from 'zod';
import {
  advancementStateSchema,
  derivedOutputDocumentSchema,
  type AdvancementState,
  type DerivedOutputDocument
} from '#system-modules/capabilities.js';
import type { GameDb } from '#infra/db/database.js';
import { parseJsonColumn, prepareRowQuery } from '#infra/db/row-query.js';

const characterDerivedStateRowSchema = z.object({
  characterId: z.string(),
  advancementStateJson: z.string(),
  derivedOutputDocumentJson: z.string()
});

export function createCharacterDerivedStateRepository(db: GameDb) {
  const selectByCharacter = prepareRowQuery(db, {
    label: 'character derived state',
    row: characterDerivedStateRowSchema,
    sql: `
            SELECT
              character_id AS characterId,
              advancement_state_json AS advancementStateJson,
              derived_output_document_json AS derivedOutputDocumentJson
            FROM character_derived_state_documents
            WHERE character_id = ?
          `
  });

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
      const row = selectByCharacter.get(characterId);

      if (!row) {
        return null;
      }

      const owner = `character ${row.characterId}`;

      return {
        characterId: row.characterId,
        advancementState: parseJsonColumn(advancementStateSchema, row.advancementStateJson, {
          column: 'advancement_state_json',
          owner
        }),
        document: parseJsonColumn(derivedOutputDocumentSchema, row.derivedOutputDocumentJson, {
          column: 'derived_output_document_json',
          owner
        })
      };
    }
  };
}
