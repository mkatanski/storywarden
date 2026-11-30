import type { CharacterSummary } from './character.types';
import { getPointer } from '@storywarden/shared/util';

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

/** The character's name at the sheet's display name pointer, or its id when the sheet has none. */
export function displayNameOf(
  character: { id: string; moduleSheet: Record<string, unknown> },
  displayNamePointer: string
): string {
  const displayNameValue = getPointer(character.moduleSheet, displayNamePointer);

  return typeof displayNameValue === 'string' && displayNameValue.trim().length > 0
    ? displayNameValue
    : character.id;
}

export function summarizeModuleSheet(
  character: ModuleSheetSummaryInput,
  mappings: ModuleSheetSummaryMappings
): CharacterSummary {
  const summary = mappings.summary
    .map((pointer) => getPointer(character.moduleSheet, pointer))
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);

  return {
    id: character.id,
    kind: character.kind,
    displayName: displayNameOf(character, mappings.displayName),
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
