import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type {
  CharacterIdRow,
  CharacterSummary,
  StoredRuntimeCharacter
} from '../../../domain/character.types';
import {
  runtimeCharacters,
  selectRow,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  hydrateRuntimeCharacter,
  runtimeCharacterRowSchema,
  runtimeCharacterSummaryRowSchema,
  summarizeRuntimeRow
} from './rows';

const runtimeCharacterRow = { label: 'runtime character', row: runtimeCharacterRowSchema };

const characterIdRow = {
  label: 'runtime character id',
  row: z.object({ id: z.string() }) satisfies z.ZodType<CharacterIdRow>
};

const runtimeCharacterSummaryRow = {
  label: 'runtime character summary',
  row: runtimeCharacterSummaryRowSchema
};

/** Runtime character reads. */
export class CharacterQueries {
  constructor(private readonly db: DrizzleDb) {}

  get(id: string): StoredRuntimeCharacter | null {
    const row = selectRow(
      this.db
        .select({
          id: runtimeCharacters.id,
          campaignId: runtimeCharacters.campaignId,
          systemModuleId: runtimeCharacters.systemModuleId,
          systemModuleVersion: runtimeCharacters.systemModuleVersion,
          kind: runtimeCharacters.kind,
          sheetVersion: runtimeCharacters.sheetVersion,
          sourceLibraryId: runtimeCharacters.sourceLibraryId,
          moduleSheetJson: runtimeCharacters.moduleSheetJson,
          derivedCacheJson: runtimeCharacters.derivedCacheJson
        })
        .from(runtimeCharacters)
        .where(eq(runtimeCharacters.id, id)),
      runtimeCharacterRow
    );

    if (!row) {
      return null;
    }

    return hydrateRuntimeCharacter(row);
  }

  listIdsByCampaign(campaignId: string): CharacterIdRow[] {
    return selectRows(
      this.db
        .select({ id: runtimeCharacters.id })
        .from(runtimeCharacters)
        .where(eq(runtimeCharacters.campaignId, campaignId))
        .orderBy(runtimeCharacters.createdAt, runtimeCharacters.id),
      characterIdRow
    );
  }

  listSummaries(campaignId: string): CharacterSummary[] {
    return selectRows(
      this.db
        .select({
          id: runtimeCharacters.id,
          kind: runtimeCharacters.kind,
          sourceLibraryId: runtimeCharacters.sourceLibraryId,
          derivedCacheJson: runtimeCharacters.derivedCacheJson
        })
        .from(runtimeCharacters)
        .where(eq(runtimeCharacters.campaignId, campaignId))
        .orderBy(runtimeCharacters.createdAt, runtimeCharacters.id),
      runtimeCharacterSummaryRow
    ).map((row) => summarizeRuntimeRow(row));
  }
}
