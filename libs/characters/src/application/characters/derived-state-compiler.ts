import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import type {
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView
} from '../ports/advancement-providers.port';
import type { CharactersSystem } from '../ports/characters-system-source.port';
import { CharacterRulesLookups } from '../ports/character-rules-lookups.port';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../domain/character-summary';
import type { RuntimeCharacterRecord } from '../../domain/character.types';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { OwnedCollections } from '../owned-collections/owned-collections';

/**
 * Compiles a character's advancement-derived state when the campaign's pinned module enables it,
 * and builds the derived cache from it and the sheet summary.
 */
@Injectable()
export class DerivedStateCompiler {
  constructor(
    private readonly advancementDerivedStateService: AdvancementDerivedStateService,
    private readonly ownedCollections: OwnedCollections,
    private readonly rulesLookups: CharacterRulesLookups
  ) {}

  /** `null` when the campaign's module has no advancement-derived state. */
  compileIfEnabled(
    campaign: CampaignContext,
    input: {
      characterId: string;
      sheetVersion: number;
      moduleSheet: Record<string, unknown>;
      runtimeCollections?: DerivedRuntimeCollectionsView;
    }
  ): CompiledCharacterDerivedState | null {
    const service = this.advancementDerivedStateService;

    if (!service.isEnabled(campaign)) {
      return null;
    }

    const lookup = this.rulesLookups.advancementDerivedStateLookup(campaign.system);

    if (!lookup) {
      throw new Error(
        'advancementDerivedStateLookup is required when advancementDerivedStateService is configured'
      );
    }

    return service.compile(campaign, {
      characterId: input.characterId,
      sheetVersion: input.sheetVersion,
      moduleSheet: input.moduleSheet,
      runtimeCollections: input.runtimeCollections,
      lookup
    });
  }

  /** The character's owned items and prepared powers. */
  buildRuntimeCollectionsView(
    campaign: CampaignContext,
    characterId: string
  ): DerivedRuntimeCollectionsView {
    const { ownedCollections } = this;
    const owner = { kind: 'character' as const, id: characterId };

    return {
      ownedItems: ownedCollections.listOwnedItems(owner).map((item) => ({
        itemRef: item.itemRef,
        location: item.location,
        ...(item.assignmentKey ? { assignmentKey: item.assignmentKey } : {})
      })),
      preparedPowerRefs: ownedCollections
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
