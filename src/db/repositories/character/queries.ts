import type { CharacterSummary } from '../../../core/types.js';
import type { GameDb } from '../../database.js';
import {
  hydrateRuntimeCharacter,
  summarizeLegacyRow,
  summarizeRuntimeRow,
  type LegacyCharacterRow,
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

// A campaign can hold runtime characters and legacy `characters` rows. Runtime rows come first,
// and a legacy row is skipped when a runtime row has the same id.

export function listCharacterIdsByCampaign(db: GameDb, campaignId: string) {
  const runtimeRows = listRuntimeIds(db, campaignId);
  const runtimeIds = new Set(runtimeRows.map((row) => row.id));
  const legacyRows = listLegacyIds(db, campaignId).filter((row) => !runtimeIds.has(row.id));

  return [...runtimeRows, ...legacyRows];
}

export function listCharacterSummaries(db: GameDb, campaignId: string): CharacterSummary[] {
  const runtimeSummaries = listRuntimeSummaries(db, campaignId);
  const runtimeIds = new Set(runtimeSummaries.map((row) => row.id));
  const legacySummaries = listLegacySummaries(db, campaignId).filter(
    (row) => !runtimeIds.has(row.id)
  );

  return [...runtimeSummaries, ...legacySummaries];
}

function listRuntimeSummaries(db: GameDb, campaignId: string) {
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

function listLegacySummaries(db: GameDb, campaignId: string) {
  const rows = db
    .prepare(
      `
          SELECT
            id,
            name,
            level,
            hp_current AS hpCurrent,
            hp_max AS hpMax
          FROM characters
          WHERE campaign_id = ?
          ORDER BY name, id
        `
    )
    .all(campaignId) as LegacyCharacterRow[];

  return rows.map((row) => summarizeLegacyRow(row));
}

function listRuntimeIds(db: GameDb, campaignId: string) {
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

function listLegacyIds(db: GameDb, campaignId: string) {
  return db
    .prepare(
      `
          SELECT id
          FROM characters
          WHERE campaign_id = ?
          ORDER BY name, id
        `
    )
    .all(campaignId) as Array<{ id: string }>;
}
