import type { CharacterStateReconciliation } from '../../character-state/projection-service.js';
import {
  buildRuntimeCollectionsView,
  compileDerivedStateIfEnabled,
  mergeCompiledDerivedCache
} from './derived-state.js';
import type { CharacterPersistenceDeps, RuntimeCharacterRecord } from './types.js';

/**
 * Recompiles the derived cache (unless a runtime collection changed and the system seeds
 * none) and reconciles the character's runtime state without a new sheet version.
 */
export function refreshCharacterProjection(
  options: CharacterPersistenceDeps,
  input: {
    campaignId: string;
    characterId: string;
    trigger: 'runtime_collection_mutated' | 'startup';
  }
): CharacterStateReconciliation {
  const character = options.repo.get(input.characterId);

  if (!character || character.campaignId !== input.campaignId) {
    throw new Error(`Character not found: ${input.characterId}`);
  }

  const shouldRefreshDerivedCache =
    input.trigger !== 'runtime_collection_mutated' || !!options.system.character.runtimeCollections;
  const compiled = shouldRefreshDerivedCache
    ? compileDerivedStateIfEnabled({
        characterId: character.id,
        sheetVersion: character.sheetVersion,
        moduleSheet: character.moduleSheet,
        runtimeCollections: buildRuntimeCollectionsView({
          characterId: character.id,
          options
        }),
        options
      })
    : null;
  const nextRecord: RuntimeCharacterRecord = compiled
    ? {
        ...character,
        derivedCache: mergeCompiledDerivedCache({
          record: character,
          compiled,
          options
        })
      }
    : character;

  return options.transaction(() => {
    if (compiled && options.advancementDerivedStateService) {
      options.repo.upsert(nextRecord);
      options.advancementDerivedStateService.upsert({
        characterId: nextRecord.id,
        compiled
      });
    }

    return options.projectionService.reconcileCharacterState({
      character: {
        ...nextRecord,
        derivedCache: nextRecord.derivedCache ?? {}
      },
      trigger: input.trigger
    });
  });
}
