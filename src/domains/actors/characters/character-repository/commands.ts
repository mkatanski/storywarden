import type { GameDb } from '#infra/db/database.js';

export type UpsertRuntimeCharacterInput = {
  id: string;
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  kind: string;
  sheetVersion: number;
  sourceLibraryId?: string;
  moduleSheet: Record<string, unknown>;
  derivedCache?: Record<string, unknown>;
};

export function upsertRuntimeCharacter(db: GameDb, input: UpsertRuntimeCharacterInput) {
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
}
