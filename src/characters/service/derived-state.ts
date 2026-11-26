import type {
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView
} from '../../advancement-derived-state/types.js';
import { mergeCharacterSummaryIntoDerivedCache, summarizeModuleSheet } from '../summary.js';
import type { CharacterServiceOptions, RuntimeCharacterRecord } from './types.js';

export function compileDerivedStateIfEnabled(input: {
  characterId: string;
  sheetVersion: number;
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  options: Pick<
    CharacterServiceOptions,
    'advancementDerivedStateService' | 'advancementDerivedStateLookup'
  >;
}) {
  if (!input.options.advancementDerivedStateService) {
    return null;
  }

  if (!input.options.advancementDerivedStateLookup) {
    throw new Error(
      'advancementDerivedStateLookup is required when advancementDerivedStateService is configured'
    );
  }

  return input.options.advancementDerivedStateService.compile({
    characterId: input.characterId,
    sheetVersion: input.sheetVersion,
    moduleSheet: input.moduleSheet,
    runtimeCollections: input.runtimeCollections,
    lookup: input.options.advancementDerivedStateLookup
  });
}

export function buildRuntimeCollectionsView(input: {
  characterId: string;
  options: Pick<CharacterServiceOptions, 'ownedRuntimeCollections'>;
}): DerivedRuntimeCollectionsView | undefined {
  const ownedRuntimeCollections = input.options.ownedRuntimeCollections;

  if (!ownedRuntimeCollections) {
    return undefined;
  }

  const owner = { kind: 'character' as const, id: input.characterId };

  return {
    ownedItems: ownedRuntimeCollections.listOwnedItems(owner).map((item) => ({
      itemRef: item.itemRef,
      location: item.location,
      ...(item.assignmentKey ? { assignmentKey: item.assignmentKey } : {})
    })),
    preparedPowerRefs: ownedRuntimeCollections
      .listPowerState(owner)
      .prepared.map((prepared) => prepared.powerRef)
  };
}

export function mergeCompiledDerivedCache(input: {
  record: RuntimeCharacterRecord;
  compiled?: CompiledCharacterDerivedState | null;
  options: Pick<CharacterServiceOptions, 'system'>;
}) {
  const summary = summarizeModuleSheet(input.record, input.options.system.character.mappings);

  return mergeCharacterSummaryIntoDerivedCache({
    derivedCache: input.compiled?.derivedCacheView ?? {},
    summary
  });
}
