import { z } from 'zod';
import type { CharacterSummary } from '#shared/core-types.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';
import {
  hydrateRuntimeCharacter,
  runtimeCharacterRowSchema,
  runtimeCharacterSummaryRowSchema,
  summarizeRuntimeRow
} from './rows.js';

const characterIdRowSchema = z.object({ id: z.string() });

/** Runtime character reads, prepared once when the repository is created. */
export function prepareCharacterQueries(db: GameDb) {
  const selectById = prepareRowQuery(db, {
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
  const selectIdsByCampaign = prepareRowQuery(db, {
    label: 'runtime character id',
    row: characterIdRowSchema,
    sql: `
          SELECT id
          FROM runtime_characters
          WHERE campaign_id = ?
          ORDER BY created_at, id
        `
  });
  const selectSummariesByCampaign = prepareRowQuery(db, {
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

  return {
    getRuntimeCharacter(id: string) {
      const row = selectById.get(id);

      if (!row) {
        return null;
      }

      return hydrateRuntimeCharacter(row);
    },
    listCharacterIdsByCampaign(campaignId: string) {
      return selectIdsByCampaign.all(campaignId);
    },
    listCharacterSummaries(campaignId: string): CharacterSummary[] {
      return selectSummariesByCampaign.all(campaignId).map((row) => summarizeRuntimeRow(row));
    }
  };
}
