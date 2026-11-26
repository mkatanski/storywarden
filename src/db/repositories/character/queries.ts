import type { CharacterSummary } from '../../../core/types.js';
import type { GameDb } from '../../database.js';
import {
  hydrateRuntimeCharacter,
  summarizeRuntimeRow,
  type RuntimeCharacterRow,
  type RuntimeCharacterSummaryRow
} from './rows.js';

export function getRuntimeCharacter(db: GameDb, id: string) {
  const row = db
    .prepare(
      `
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
    )
    .get(id) as RuntimeCharacterRow | undefined;

  if (!row) {
    return null;
  }

  return hydrateRuntimeCharacter(row);
}

export function listCharacterIdsByCampaign(db: GameDb, campaignId: string) {
  return db
    .prepare(
      `
          SELECT id
          FROM runtime_characters
          WHERE campaign_id = ?
          ORDER BY created_at, id
        `
    )
    .all(campaignId) as Array<{ id: string }>;
}

export function listCharacterSummaries(db: GameDb, campaignId: string): CharacterSummary[] {
  const rows = db
    .prepare(
      `
          SELECT
            id,
            kind,
            source_library_id AS sourceLibraryId,
            derived_cache_json AS derivedCacheJson
          FROM runtime_characters
          WHERE campaign_id = ?
          ORDER BY created_at, id
        `
    )
    .all(campaignId) as RuntimeCharacterSummaryRow[];

  return rows.map((row) => summarizeRuntimeRow(row));
}
