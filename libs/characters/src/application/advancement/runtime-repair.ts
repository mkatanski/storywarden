import type { CampaignContext } from '@storywarden/shared/domain';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../domain/character-summary';
import type { CharacterRepository } from '../ports/character.repository';
import type { CharacterRulesLookups } from '../ports/character-rules-lookups.port';
import type { RuntimeCharacter } from '../../domain/character.types';
import type { AdvancementDerivedStateService } from './advancement-derived-state.service';
import type { DerivedRuntimeCollectionsView } from '../ports/characters.ports';

/** What a rebuild uses of the derived-state service. */
type DerivedStateRebuildService = Pick<
  AdvancementDerivedStateService,
  'isEnabled' | 'needsRebuild' | 'compile' | 'upsert'
>;

export function rebuildCharacterDerivedStateIfStale(input: {
  campaign: CampaignContext;
  character: RuntimeCharacter;
  advancementDerivedStateService: DerivedStateRebuildService;
  /** Asked for the advancement lookup only when the character needs a rebuild. */
  rulesLookups: CharacterRulesLookups;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  characterRepo: Pick<CharacterRepository, 'upsert'>;
  mappings: {
    displayName: string;
    summary: string[];
  };
}) {
  const { campaign } = input;
  const service = input.advancementDerivedStateService;

  if (!service.isEnabled(campaign)) {
    return {
      rebuilt: false,
      character: input.character
    };
  }

  if (!service.needsRebuild(campaign, { character: input.character })) {
    return {
      rebuilt: false,
      character: input.character
    };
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
    return {
      rebuilt: false,
      character: input.character
    };
  }

  const summary = summarizeModuleSheet(input.character, input.mappings);
  const nextCharacter = {
    ...input.character,
    derivedCache: mergeCharacterSummaryIntoDerivedCache({
      derivedCache: compiled.derivedCacheView,
      summary
    })
  };

  input.characterRepo.upsert(nextCharacter);
  service.upsert({
    characterId: input.character.id,
    compiled
  });

  return {
    rebuilt: true,
    character: nextCharacter
  };
}
