import type { CharacterSummary } from '#shared/core-types.js';
import { getPointer } from '#shared/json-pointer.js';

export type ModuleSheetSummaryInput = {
  id: string;
  kind: string;
  sourceLibraryId?: string;
  moduleSheet: Record<string, unknown>;
};

export type ModuleSheetSummaryMappings = {
  displayName: string;
  summary: string[];
};

export function summarizeModuleSheet(
  character: ModuleSheetSummaryInput,
  mappings: ModuleSheetSummaryMappings
): CharacterSummary {
  const displayNameValue = getPointer(character.moduleSheet, mappings.displayName);
  const summary = mappings.summary
    .map((pointer) => getPointer(character.moduleSheet, pointer))
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);

  return {
    id: character.id,
    kind: character.kind,
    displayName:
      typeof displayNameValue === 'string' && displayNameValue.trim().length > 0
        ? displayNameValue
        : character.id,
    summary,
    ...(character.sourceLibraryId ? { sourceLibraryId: character.sourceLibraryId } : {})
  };
}

export function mergeCharacterSummaryIntoDerivedCache(input: {
  derivedCache: Record<string, unknown>;
  summary: CharacterSummary;
}) {
  return {
    ...input.derivedCache,
    displayName: input.summary.displayName,
    summary: input.summary.summary
  };
}
