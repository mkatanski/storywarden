import type {
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView
} from '../../ports/characters.ports';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../../domain/character-summary';
import type { CharacterServiceDeps, RuntimeCharacterRecord } from './types';

export type DerivedStateCompilerDeps = Pick<
  CharacterServiceDeps,
  | 'advancementDerivedStateService'
  | 'advancementDerivedStateLookup'
  | 'ownedRuntimeCollections'
  | 'system'
>;

/**
 * Compiles a character's advancement-derived state when the system enables it, and builds the
 * derived cache from it and the sheet summary.
 */
export class DerivedStateCompiler {
  constructor(private readonly deps: DerivedStateCompilerDeps) {}

  /** `null` when the system has no advancement-derived state. */
  compileIfEnabled(input: {
    characterId: string;
    sheetVersion: number;
    moduleSheet: Record<string, unknown>;
    runtimeCollections?: DerivedRuntimeCollectionsView;
  }): CompiledCharacterDerivedState | null {
    if (!this.deps.advancementDerivedStateService) {
      return null;
    }

    if (!this.deps.advancementDerivedStateLookup) {
      throw new Error(
        'advancementDerivedStateLookup is required when advancementDerivedStateService is configured'
      );
    }

    return this.deps.advancementDerivedStateService.compile({
      characterId: input.characterId,
      sheetVersion: input.sheetVersion,
      moduleSheet: input.moduleSheet,
      runtimeCollections: input.runtimeCollections,
      lookup: this.deps.advancementDerivedStateLookup
    });
  }

  /** The character's owned items and prepared powers; `undefined` without runtime collections. */
  buildRuntimeCollectionsView(characterId: string): DerivedRuntimeCollectionsView | undefined {
    const ownedRuntimeCollections = this.deps.ownedRuntimeCollections;

    if (!ownedRuntimeCollections) {
      return undefined;
    }

    const owner = { kind: 'character' as const, id: characterId };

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

  mergeCompiledDerivedCache(
    record: RuntimeCharacterRecord,
    compiled?: CompiledCharacterDerivedState | null
  ) {
    const summary = summarizeModuleSheet(record, this.deps.system.character.mappings);

    return mergeCharacterSummaryIntoDerivedCache({
      derivedCache: compiled?.derivedCacheView ?? {},
      summary
    });
  }
}
