import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../domain/character-summary';
import type { CharacterRepository } from '../../infrastructure/persistence/sqlite-character.repository';
import type { RuntimeCharacter } from '../../domain/character.types';
import type { AdvancementDerivedStateService } from './advancement-derived-state.service';
import type {
  AdvancementDerivedStateLookup,
  DerivedRuntimeCollectionsView
} from '../ports/characters.ports';

/**
 * What a rebuild uses of the derived-state service. Without `isEnabled`, a service counts as
 * enabled.
 */
type DerivedStateRebuildService = Pick<
  AdvancementDerivedStateService,
  'needsRebuild' | 'compile' | 'upsert'
> &
  Partial<Pick<AdvancementDerivedStateService, 'isEnabled'>>;

export function rebuildCharacterDerivedStateIfStale(input: {
  character: RuntimeCharacter;
  advancementDerivedStateService?: DerivedStateRebuildService;
  advancementDerivedStateLookup?: AdvancementDerivedStateLookup;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  characterRepo: Pick<CharacterRepository, 'upsert'>;
  mappings: {
    displayName: string;
    summary: string[];
  };
}) {
  const service = input.advancementDerivedStateService;

  if (!service) {
    return {
      rebuilt: false,
      character: input.character
    };
  }

  if (typeof service.isEnabled === 'function' && !service.isEnabled()) {
    return {
      rebuilt: false,
      character: input.character
    };
  }

  if (!service.needsRebuild({ character: input.character })) {
    return {
      rebuilt: false,
      character: input.character
    };
  }

  if (!input.advancementDerivedStateLookup) {
    throw new Error(
      'advancementDerivedStateLookup is required when advancementDerivedStateService is enabled'
    );
  }

  const compiled = service.compile({
    characterId: input.character.id,
    sheetVersion: input.character.sheetVersion,
    moduleSheet: input.character.moduleSheet,
    runtimeCollections: input.runtimeCollections,
    lookup: input.advancementDerivedStateLookup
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
