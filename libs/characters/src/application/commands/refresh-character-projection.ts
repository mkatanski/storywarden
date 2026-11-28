import type { SessionContext } from '@storywarden/shared/domain';
import type {
  CharacterProjection,
  CharacterProjections
} from '../characters/character-projections';
import type { CharacterReconciliationRecorder } from '../state/character-reconciliation-recorder';

// The character projection refresh that the owned item and power commands run after each change
// of a character's owned collection, inside their transaction.

/** What `refreshCharacterProjection` uses: the refresh itself, and the reconciliation recorder. */
export type CharacterProjectionRefresh = {
  characterProjections: CharacterProjections;
  reconciliationRecorder: CharacterReconciliationRecorder;
};

/**
 * Refreshes the character's projection after a change of its owned collection, records the
 * reconciliation the refresh made, and hands back the character and the state it saved.
 */
export function refreshCharacterProjection(
  { characterProjections, reconciliationRecorder }: CharacterProjectionRefresh,
  session: SessionContext,
  characterId: string
): CharacterProjection {
  const projection = characterProjections.refresh(session, {
    characterId,
    trigger: 'runtime_collection_mutated'
  });

  reconciliationRecorder.record(session, {
    characterId,
    reconciliation: projection.reconciliation
  });
  return projection;
}
