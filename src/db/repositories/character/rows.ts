import type { CharacterSummary } from '../../../core/types.js';

/** A `runtime_characters` row with its JSON columns still serialized. */
export type RuntimeCharacterRow = {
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

/** The `runtime_characters` columns a character summary is built from. */
export type RuntimeCharacterSummaryRow = {
  id: string;
  kind: string;
  sourceLibraryId: string | null;
  derivedCacheJson: string;
};

/** A row of the pre-module `characters` table. */
export type LegacyCharacterRow = {
  id: string;
  name: string;
  level: number;
  hpCurrent: number;
  hpMax: number;
};

export function hydrateRuntimeCharacter(row: RuntimeCharacterRow) {
  return {
    ...row,
    sourceLibraryId: row.sourceLibraryId ?? undefined,
    moduleSheet: JSON.parse(row.moduleSheetJson) as Record<string, unknown>,
    derivedCache: JSON.parse(row.derivedCacheJson) as Record<string, unknown>
  };
}

function parseSummary(input: unknown): string[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input.map((entry) => String(entry));
}

export function summarizeRuntimeRow(row: RuntimeCharacterSummaryRow): CharacterSummary {
  const derivedCache = JSON.parse(row.derivedCacheJson) as {
    displayName?: unknown;
    summary?: unknown;
  };

  return {
    id: row.id,
    kind: row.kind,
    displayName: typeof derivedCache.displayName === 'string' ? derivedCache.displayName : row.id,
    summary: parseSummary(derivedCache.summary),
    sourceLibraryId: row.sourceLibraryId ?? undefined
  };
}

export function summarizeLegacyRow(row: LegacyCharacterRow): CharacterSummary {
  return {
    id: row.id,
    kind: 'legacy',
    displayName: row.name,
    summary: [`Level ${row.level}`, `HP ${row.hpCurrent}/${row.hpMax}`]
  };
}
