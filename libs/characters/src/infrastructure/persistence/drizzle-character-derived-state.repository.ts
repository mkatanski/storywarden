import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  advancementStateSchema,
  derivedOutputDocumentSchema,
  type CharacterDerivedStateRecord
} from '../../domain/advancement.types';
import {
  GameDatabase,
  type GameDb,
  parseJsonColumn,
  prepareRowQuery,
  type RowQuery
} from '@storywarden/core/database';
import { CharacterDerivedStateRepository } from '../../application/ports/character-derived-state.repository';

const characterDerivedStateRowSchema = z.object({
  characterId: z.string(),
  advancementStateJson: z.string(),
  derivedOutputDocumentJson: z.string()
});

type CharacterDerivedStateRow = z.infer<typeof characterDerivedStateRowSchema>;

/** The derived state of each character in `character_derived_state_documents`, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteCharacterDerivedStateRepository extends CharacterDerivedStateRepository {
  private readonly db: GameDb;
  private readonly selectByCharacter: RowQuery<CharacterDerivedStateRow>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectByCharacter = prepareRowQuery(this.db, {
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

  override upsert(input: CharacterDerivedStateRecord): void {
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

  override get(characterId: string): CharacterDerivedStateRecord | null {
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
