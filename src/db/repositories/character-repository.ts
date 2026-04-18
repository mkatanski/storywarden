import type { GameDb } from '../database.js';
import type { CharacterSummary } from '../../core/types.js';

type RuntimeCharacterRow = {
  id: string;
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  kind: string;
  sheetVersion: number;
  sourceLibraryId: string | null;
  moduleSheetJson: string;
  derivedCacheJson: string;
};

type LegacyCharacterRow = {
  id: string;
  name: string;
  level: number;
  hpCurrent: number;
  hpMax: number;
};

function parseSummary(input: unknown): string[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input.map((entry) => String(entry));
}

function summarizeRuntimeRow(row: {
  id: string;
  kind: string;
  sourceLibraryId: string | null;
  derivedCacheJson: string;
}): CharacterSummary {
  const derivedCache = JSON.parse(row.derivedCacheJson) as {
    displayName?: unknown;
    summary?: unknown;
  };

  return {
    id: row.id,
    kind: row.kind,
    displayName:
      typeof derivedCache.displayName === 'string' ? derivedCache.displayName : row.id,
    summary: parseSummary(derivedCache.summary),
    sourceLibraryId: row.sourceLibraryId ?? undefined
  };
}

function summarizeLegacyRow(row: LegacyCharacterRow): CharacterSummary {
  return {
    id: row.id,
    kind: 'legacy',
    displayName: row.name,
    summary: [`Level ${row.level}`, `HP ${row.hpCurrent}/${row.hpMax}`]
  };
}

export function createCharacterRepository(db: GameDb) {
  function listRuntimeSummaries(campaignId: string) {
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
      .all(campaignId) as Array<{
      id: string;
      kind: string;
      sourceLibraryId: string | null;
      derivedCacheJson: string;
    }>;

    return rows.map((row) => summarizeRuntimeRow(row));
  }

  function listLegacySummaries(campaignId: string) {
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

  function listRuntimeIds(campaignId: string) {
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

  function listLegacyIds(campaignId: string) {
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

  return {
    upsert(input: {
      id: string;
      campaignId: string;
      systemModuleId: string;
      systemModuleVersion: string;
      kind: string;
      sheetVersion: number;
      sourceLibraryId?: string;
      moduleSheet: Record<string, unknown>;
      derivedCache?: Record<string, unknown>;
    }) {
      db.prepare(
        `
          INSERT INTO runtime_characters (
            id,
            campaign_id,
            system_module_id,
            system_module_version,
            kind,
            sheet_version,
            source_library_id,
            module_sheet_json,
            derived_cache_json
          ) VALUES (
            @id,
            @campaignId,
            @systemModuleId,
            @systemModuleVersion,
            @kind,
            @sheetVersion,
            @sourceLibraryId,
            @moduleSheetJson,
            @derivedCacheJson
          )
          ON CONFLICT(id) DO UPDATE SET
            campaign_id = excluded.campaign_id,
            system_module_id = excluded.system_module_id,
            system_module_version = excluded.system_module_version,
            kind = excluded.kind,
            sheet_version = excluded.sheet_version,
            source_library_id = excluded.source_library_id,
            module_sheet_json = excluded.module_sheet_json,
            derived_cache_json = excluded.derived_cache_json,
            updated_at = CURRENT_TIMESTAMP
        `
      ).run({
        ...input,
        sourceLibraryId: input.sourceLibraryId ?? null,
        moduleSheetJson: JSON.stringify(input.moduleSheet),
        derivedCacheJson: JSON.stringify(input.derivedCache ?? {})
      });
    },
    get(id: string) {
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

      return {
        ...row,
        sourceLibraryId: row.sourceLibraryId ?? undefined,
        moduleSheet: JSON.parse(row.moduleSheetJson) as Record<string, unknown>,
        derivedCache: JSON.parse(row.derivedCacheJson) as Record<string, unknown>
      };
    },
    listByCampaign(campaignId: string) {
      const runtimeRows = listRuntimeIds(campaignId);
      const runtimeIds = new Set(runtimeRows.map((row) => row.id));
      const legacyRows = listLegacyIds(campaignId).filter((row) => !runtimeIds.has(row.id));

      return [...runtimeRows, ...legacyRows];
    },
    listSummaries(campaignId: string): CharacterSummary[] {
      const runtimeSummaries = listRuntimeSummaries(campaignId);
      const runtimeIds = new Set(runtimeSummaries.map((row) => row.id));
      const legacySummaries = listLegacySummaries(campaignId).filter(
        (row) => !runtimeIds.has(row.id)
      );

      return [...runtimeSummaries, ...legacySummaries];
    }
  };
}
