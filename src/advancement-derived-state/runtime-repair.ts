import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../characters/summary.js';
import type { RuntimeCharacter } from '../characters/types.js';
import type {
  AdvancementDerivedStateLookup,
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView
} from './types.js';

type AdvancementDerivedStateServiceLike = {
  isEnabled?: () => boolean;
  needsRebuild(input: { character: RuntimeCharacter }): boolean;
  compile(input: {
    characterId: string;
    sheetVersion: number;
    moduleSheet: Record<string, unknown>;
    runtimeCollections?: DerivedRuntimeCollectionsView;
    lookup: AdvancementDerivedStateLookup;
  }): CompiledCharacterDerivedState | null;
  upsert(input: { characterId: string; compiled: CompiledCharacterDerivedState }): void;
};

export function rebuildCharacterDerivedStateIfStale(input: {
  character: RuntimeCharacter;
  advancementDerivedStateService?: AdvancementDerivedStateServiceLike;
  advancementDerivedStateLookup?: AdvancementDerivedStateLookup;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  characterRepo: {
    upsert(input: RuntimeCharacter): void;
  };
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
