import { z } from 'zod';
import type { CharacterSummary } from '../../../domain/character.types';
import { parseJsonColumn } from '@storywarden/core/database';

/** A `runtime_characters` row with its JSON columns still serialized. */
export const runtimeCharacterRowSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  systemModuleId: z.string(),
  systemModuleVersion: z.string(),
  kind: z.string(),
  sheetVersion: z.number().int(),
  sourceLibraryId: z.string().nullable(),
  moduleSheetJson: z.string(),
  derivedCacheJson: z.string()
});

export type RuntimeCharacterRow = z.infer<typeof runtimeCharacterRowSchema>;

/** The `runtime_characters` columns a character summary is built from. */
export const runtimeCharacterSummaryRowSchema = z.object({
  id: z.string(),
  kind: z.string(),
  sourceLibraryId: z.string().nullable(),
  derivedCacheJson: z.string()
});

export type RuntimeCharacterSummaryRow = z.infer<typeof runtimeCharacterSummaryRowSchema>;

// The module sheet and derived cache are written from objects; their shape belongs to the system
// module, so only "a JSON object" is checked here.
const storedObjectSchema = z.record(z.string(), z.unknown());

/**
 * A runtime character as `CharacterRepository.get` returns it: the row with its JSON columns
 * parsed into `moduleSheet` and `derivedCache`. The serialized columns stay on the object too.
 */
export type StoredRuntimeCharacter = Omit<RuntimeCharacterRow, 'sourceLibraryId'> & {
  sourceLibraryId: string | undefined;
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

export function hydrateRuntimeCharacter(row: RuntimeCharacterRow): StoredRuntimeCharacter {
  const owner = `runtime character ${row.id}`;

  return {
    ...row,
    sourceLibraryId: row.sourceLibraryId ?? undefined,
    moduleSheet: parseJsonColumn(storedObjectSchema, row.moduleSheetJson, {
      column: 'module_sheet_json',
      owner
    }),
    derivedCache: parseJsonColumn(storedObjectSchema, row.derivedCacheJson, {
      column: 'derived_cache_json',
      owner
    })
  };
}

function parseSummary(input: unknown): string[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input.map((entry) => String(entry));
}

export function summarizeRuntimeRow(row: RuntimeCharacterSummaryRow): CharacterSummary {
  const derivedCache = parseJsonColumn(storedObjectSchema, row.derivedCacheJson, {
    column: 'derived_cache_json',
    owner: `runtime character ${row.id}`
  });

  return {
    id: row.id,
    kind: row.kind,
    displayName: typeof derivedCache.displayName === 'string' ? derivedCache.displayName : row.id,
    summary: parseSummary(derivedCache.summary),
    sourceLibraryId: row.sourceLibraryId ?? undefined
  };
}
