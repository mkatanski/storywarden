import type { SessionContext } from '@storywarden/shared/domain';
import type { CharacterProjections } from '../../application/characters/character-projections';
import type { CharacterReconciliationRecorder } from '../../application/state/character-reconciliation-recorder';

// The character projection refresh that the owned item and power tools run after each mutation of
// a character's owned runtime collections, inside their transaction.

/** What `refreshCharacterProjection` uses: the refresh itself, and the reconciliation recorder. */
export type CharacterProjectionRefresh = {
  characterProjections: CharacterProjections;
  reconciliationRecorder: CharacterReconciliationRecorder;
};

/**
 * Refreshes the character's projection after a mutation of its owned runtime collections, and
 * records the reconciliation the refresh made.
 */
export function refreshCharacterProjection(
  { characterProjections, reconciliationRecorder }: CharacterProjectionRefresh,
  session: SessionContext,
  characterId: string
): void {
  const { reconciliation } = characterProjections.refresh(session, {
    characterId,
    trigger: 'runtime_collection_mutated'
  });

  reconciliationRecorder.record(session, { characterId, reconciliation });
}
