import { sql } from 'drizzle-orm';
import { runStatement, runtimeCharacters, type DrizzleDb } from '@storywarden/core/database';
import type { UpsertRuntimeCharacterInput } from '../../../application/ports/character.repository';

/** Runtime character writes. They open no transaction of their own. */
export class CharacterCommands {
  constructor(private readonly db: DrizzleDb) {}

  /** Inserts the character, or replaces every column of the existing one with the same id. */
  upsert(input: UpsertRuntimeCharacterInput): void {
    runStatement(
      this.db
        .insert(runtimeCharacters)
        .values({
          id: input.id,
          campaignId: input.campaignId,
          systemModuleId: input.systemModuleId,
          systemModuleVersion: input.systemModuleVersion,
          kind: input.kind,
          sheetVersion: input.sheetVersion,
          sourceLibraryId: input.sourceLibraryId ?? null,
          moduleSheetJson: JSON.stringify(input.moduleSheet),
          derivedCacheJson: JSON.stringify(input.derivedCache ?? {})
        })
        .onConflictDoUpdate({
          target: runtimeCharacters.id,
          set: {
            campaignId: sql`excluded.campaign_id`,
            systemModuleId: sql`excluded.system_module_id`,
            systemModuleVersion: sql`excluded.system_module_version`,
            kind: sql`excluded.kind`,
            sheetVersion: sql`excluded.sheet_version`,
            sourceLibraryId: sql`excluded.source_library_id`,
            moduleSheetJson: sql`excluded.module_sheet_json`,
            derivedCacheJson: sql`excluded.derived_cache_json`,
            updatedAt: sql`CURRENT_TIMESTAMP`
          }
        })
    );
  }
}
