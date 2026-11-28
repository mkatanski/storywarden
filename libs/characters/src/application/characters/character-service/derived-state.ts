import type { CampaignContext } from '@storywarden/shared/domain';
import type {
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView
} from '../../ports/characters.ports';
import type { CharactersSystem } from '../../ports/characters-system-source.port';
import type { CharactersCampaignContext } from '../../characters-context.types';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../../domain/character-summary';
import type { RuntimeCharacterRecord } from '../../../domain/character.types';
import type { CharacterServiceDeps } from './types';

export type DerivedStateCompilerDeps = Pick<
  CharacterServiceDeps,
  'advancementDerivedStateService' | 'ownedRuntimeCollections'
>;

/**
 * Compiles a character's advancement-derived state when the campaign's pinned module enables it,
 * and builds the derived cache from it and the sheet summary.
 */
export class DerivedStateCompiler {
  constructor(private readonly deps: DerivedStateCompilerDeps) {}

  /** `null` when the campaign's module has no advancement-derived state. */
  compileIfEnabled(
    campaign: CharactersCampaignContext,
    input: {
      characterId: string;
      sheetVersion: number;
      moduleSheet: Record<string, unknown>;
      runtimeCollections?: DerivedRuntimeCollectionsView;
    }
  ): CompiledCharacterDerivedState | null {
    const service = this.deps.advancementDerivedStateService;

    if (!service.isEnabled(campaign)) {
      return null;
    }

    if (!campaign.advancementDerivedStateLookup) {
      throw new Error(
        'advancementDerivedStateLookup is required when advancementDerivedStateService is configured'
      );
    }

    return service.compile(campaign, {
      characterId: input.characterId,
      sheetVersion: input.sheetVersion,
      moduleSheet: input.moduleSheet,
      runtimeCollections: input.runtimeCollections,
      lookup: campaign.advancementDerivedStateLookup
    });
  }

  /** The character's owned items and prepared powers. */
  buildRuntimeCollectionsView(
    campaign: CampaignContext,
    characterId: string
  ): DerivedRuntimeCollectionsView {
    const { ownedRuntimeCollections } = this.deps;
    const owner = { kind: 'character' as const, id: characterId };

    return {
      ownedItems: ownedRuntimeCollections.listOwnedItems(owner).map((item) => ({
        itemRef: item.itemRef,
        location: item.location,
        ...(item.assignmentKey ? { assignmentKey: item.assignmentKey } : {})
      })),
      preparedPowerRefs: ownedRuntimeCollections
        .listPowerState(campaign, owner)
        .prepared.map((prepared) => prepared.powerRef)
    };
  }

  mergeCompiledDerivedCache(
    system: CharactersSystem,
    record: RuntimeCharacterRecord,
    compiled?: CompiledCharacterDerivedState | null
  ) {
    const summary = summarizeModuleSheet(record, system.character.mappings);

    return mergeCharacterSummaryIntoDerivedCache({
      derivedCache: compiled?.derivedCacheView ?? {},
      summary
    });
  }
}
