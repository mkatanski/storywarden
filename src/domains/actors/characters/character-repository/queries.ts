import { z } from 'zod';
import type { CharacterSummary } from '../types.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import {
  hydrateRuntimeCharacter,
  runtimeCharacterRowSchema,
  runtimeCharacterSummaryRowSchema,
  summarizeRuntimeRow,
  type RuntimeCharacterRow,
  type RuntimeCharacterSummaryRow,
  type StoredRuntimeCharacter
} from './rows.js';

const characterIdRowSchema = z.object({ id: z.string() });

/** One runtime character's id, as `listIdsByCampaign` returns it. */
export type CharacterIdRow = z.infer<typeof characterIdRowSchema>;

/** Runtime character reads, prepared once. */
export class CharacterQueries {
  private readonly selectById: RowQuery<RuntimeCharacterRow>;
  private readonly selectIdsByCampaign: RowQuery<CharacterIdRow>;
  private readonly selectSummariesByCampaign: RowQuery<RuntimeCharacterSummaryRow>;

  constructor(db: GameDb) {
    this.selectById = prepareRowQuery(db, {
      label: 'runtime character',
      row: runtimeCharacterRowSchema,
      sql: `
            SELECT
              id,
              campaign_id AS campaignId,
              system_module_id AS systemModuleId,
              system_module_version AS systemModuleVersion,
              kind,
              sheet_version AS sheetVersion,
              source_library_id AS sourceLibraryId,
              module_sheet_json AS moduleSheetJson,
              derived_cache_json AS derivedCacheJson
            FROM runtime_characters
            WHERE id = ?
          `
    });
    this.selectIdsByCampaign = prepareRowQuery(db, {
      label: 'runtime character id',
      row: characterIdRowSchema,
      sql: `
          SELECT id
          FROM runtime_characters
          WHERE campaign_id = ?
          ORDER BY created_at, id
        `
    });
    this.selectSummariesByCampaign = prepareRowQuery(db, {
      label: 'runtime character summary',
      row: runtimeCharacterSummaryRowSchema,
      sql: `
          SELECT
            id,
            kind,
            source_library_id AS sourceLibraryId,
            derived_cache_json AS derivedCacheJson
          FROM runtime_characters
          WHERE campaign_id = ?
          ORDER BY created_at, id
        `
    });
  }

  get(id: string): StoredRuntimeCharacter | null {
    const row = this.selectById.get(id);

    if (!row) {
      return null;
    }

    return hydrateRuntimeCharacter(row);
  }

  listIdsByCampaign(campaignId: string): CharacterIdRow[] {
    return this.selectIdsByCampaign.all(campaignId);
  }

  listSummaries(campaignId: string): CharacterSummary[] {
    return this.selectSummariesByCampaign.all(campaignId).map((row) => summarizeRuntimeRow(row));
  }
}
