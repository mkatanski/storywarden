import type { CampaignContext } from '@storywarden/shared/domain';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../domain/character-summary';
import type { CharacterRulesLookups } from '../ports/character-rules-lookups.port';
import type { RuntimeCharacter } from '../../domain/character.types';
import type { AdvancementDerivedStateService } from './advancement-derived-state.service';
import type {
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView
} from '../ports/advancement-providers.port';

/** What a rebuild uses of the derived-state service. */
type DerivedStateRebuildService = Pick<
  AdvancementDerivedStateService,
  'isEnabled' | 'needsRebuild' | 'compile'
>;

/** A stale derived state compiled again: the compiled state, and the derived cache it produces. */
export type DerivedStateRebuild = {
  compiled: CompiledCharacterDerivedState;
  derivedCache: Record<string, unknown>;
};

/**
 * The character's derived state compiled again when the campaign's module compiles advancement and
 * the stored state is stale, with the derived cache the compiled state and the sheet's summary
 * produce; `null` when nothing needs a rebuild. It writes nothing: the caller saves the character
 * and the compiled state.
 */
export function compileStaleDerivedState(input: {
  campaign: CampaignContext;
  character: RuntimeCharacter;
  advancementDerivedStateService: DerivedStateRebuildService;
  /** Asked for the advancement lookup only when the character needs a rebuild. */
  rulesLookups: CharacterRulesLookups;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  mappings: {
    displayName: string;
    summary: string[];
  };
}): DerivedStateRebuild | null {
  const { campaign } = input;
  const service = input.advancementDerivedStateService;

  if (!service.isEnabled(campaign)) {
    return null;
  }

  if (!service.needsRebuild(campaign, { character: input.character })) {
    return null;
  }

  const lookup = input.rulesLookups.advancementDerivedStateLookup(campaign.system);

  if (!lookup) {
    throw new Error(
      'advancementDerivedStateLookup is required when advancementDerivedStateService is enabled'
    );
  }

  const compiled = service.compile(campaign, {
    characterId: input.character.id,
    sheetVersion: input.character.sheetVersion,
    moduleSheet: input.character.moduleSheet,
    runtimeCollections: input.runtimeCollections,
    lookup
  });

  if (!compiled) {
    return null;
  }

  return {
    compiled,
    derivedCache: mergeCharacterSummaryIntoDerivedCache({
      derivedCache: compiled.derivedCacheView,
      summary: summarizeModuleSheet(input.character, input.mappings)
    })
  };
}
