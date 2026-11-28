import type { GameDb } from '@storywarden/core/database';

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

/** Runtime character writes. They open no transaction of their own. */
export class CharacterCommands {
  constructor(private readonly db: GameDb) {}

  /** Inserts the character, or replaces every column of the existing one with the same id. */
  upsert(input: UpsertRuntimeCharacterInput): void {
    this.db
      .prepare(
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
      )
      .run({
        ...input,
        sourceLibraryId: input.sourceLibraryId ?? null,
        moduleSheetJson: JSON.stringify(input.moduleSheet),
        derivedCacheJson: JSON.stringify(input.derivedCache ?? {})
      });
  }
}
