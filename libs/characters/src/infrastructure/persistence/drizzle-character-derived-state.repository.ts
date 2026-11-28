import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  advancementStateSchema,
  derivedOutputDocumentSchema,
  type CharacterDerivedStateRecord
} from '../../domain/advancement.types';
import {
  characterDerivedStateDocuments,
  DrizzleDatabase,
  type DrizzleDb,
  parseJsonColumn,
  runStatement,
  selectRow
} from '@storywarden/core/database';
import { CharacterDerivedStateRepository } from '../../application/ports/character-derived-state.repository';

const characterDerivedStateRow = {
  label: 'character derived state',
  row: z.object({
    characterId: z.string(),
    advancementStateJson: z.string(),
    derivedOutputDocumentJson: z.string()
  })
};

/** The derived state of each character in `character_derived_state_documents`, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleCharacterDerivedStateRepository extends CharacterDerivedStateRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override upsert(input: CharacterDerivedStateRecord): void {
    runStatement(
      this.db
        .insert(characterDerivedStateDocuments)
        .values({
          characterId: input.characterId,
          advancementStateJson: JSON.stringify(input.advancementState),
          derivedOutputDocumentJson: JSON.stringify(input.document)
        })
        .onConflictDoUpdate({
          target: characterDerivedStateDocuments.characterId,
          set: {
            advancementStateJson: sql`excluded.advancement_state_json`,
            derivedOutputDocumentJson: sql`excluded.derived_output_document_json`,
            updatedAt: sql`CURRENT_TIMESTAMP`
          }
        })
    );
  }

  override get(characterId: string): CharacterDerivedStateRecord | null {
    const row = selectRow(
      this.db
        .select({
          characterId: characterDerivedStateDocuments.characterId,
          advancementStateJson: characterDerivedStateDocuments.advancementStateJson,
          derivedOutputDocumentJson: characterDerivedStateDocuments.derivedOutputDocumentJson
        })
        .from(characterDerivedStateDocuments)
        .where(eq(characterDerivedStateDocuments.characterId, characterId)),
      characterDerivedStateRow
    );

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
