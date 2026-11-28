import type { SessionContext } from '@storywarden/shared/domain';
import type { CharacterService } from '../../application/characters/character.service';
import type { CharacterReconciliationRecorder } from '../../application/state/character-reconciliation-recorder';

// The character projection refresh that the owned item and power tools run after each mutation of
// a character's owned runtime collections.

/** What `refreshCharacterProjection` uses: the refresh itself, and the reconciliation recorder. */
export type CharacterProjectionRefresh = {
  characterService: CharacterService;
  reconciliationRecorder: CharacterReconciliationRecorder;
};

/**
 * Refreshes the character's projection after a mutation of its owned runtime collections, and
 * records the reconciliation the refresh made.
 */
export function refreshCharacterProjection(
  { characterService, reconciliationRecorder }: CharacterProjectionRefresh,
  session: SessionContext,
  characterId: string
): void {
  const reconciliation = characterService.refreshCharacterProjection(session, {
    characterId,
    trigger: 'runtime_collection_mutated'
  });

  reconciliationRecorder.record(session, { characterId, reconciliation });
}
