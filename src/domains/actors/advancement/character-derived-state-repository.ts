import { z } from 'zod';
import {
  advancementStateSchema,
  derivedOutputDocumentSchema,
  type AdvancementState,
  type DerivedOutputDocument
} from './types.js';
import type { GameDb } from '#infra/db/database.js';
import { parseJsonColumn, prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const characterDerivedStateRowSchema = z.object({
  characterId: z.string(),
  advancementStateJson: z.string(),
  derivedOutputDocumentJson: z.string()
});

type CharacterDerivedStateRow = z.infer<typeof characterDerivedStateRowSchema>;

/** One character's compiled advancement state and derived output document. */
export type CharacterDerivedStateRecord = {
  characterId: string;
  advancementState: AdvancementState;
  document: DerivedOutputDocument;
};

/** The derived state an advancement provider compiled for each runtime character, one per character. */
export interface CharacterDerivedStateRepository {
  /** Stores the character's derived state, replacing the one stored before. */
  upsert(input: CharacterDerivedStateRecord): void;
  get(characterId: string): CharacterDerivedStateRecord | null;
}

export class SqliteCharacterDerivedStateRepository implements CharacterDerivedStateRepository {
  private readonly selectByCharacter: RowQuery<CharacterDerivedStateRow>;

  constructor(private readonly db: GameDb) {
    this.selectByCharacter = prepareRowQuery(db, {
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
  }

  upsert(input: CharacterDerivedStateRecord): void {
    this.db
      .prepare(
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
      )
      .run({
        characterId: input.characterId,
        advancementStateJson: JSON.stringify(input.advancementState),
        derivedOutputDocumentJson: JSON.stringify(input.document)
      });
  }

  get(characterId: string): CharacterDerivedStateRecord | null {
    const row = this.selectByCharacter.get(characterId);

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
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createCharacterDerivedStateRepository(db: GameDb): CharacterDerivedStateRepository {
  return new SqliteCharacterDerivedStateRepository(db);
}
