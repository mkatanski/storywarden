import type { CharacterReconciliationRecorder } from '../../application/state/character-reconciliation-recorder';
import type { CharacterStateReconciliation } from '../../application/state/character-state-projection.service';
import type { CharactersSessionContext } from '../../application/characters-context.types';

// The character projection refresh that the owned item and power tools run after each mutation of
// a character's owned runtime collections.

export type CharacterProjectionRefreshReason =
  'owned_item_granted' | 'owned_item_location_changed' | 'power_prepared' | 'power_unprepared';

/** What `refreshCharacterProjection` uses: the refresh itself, and the reconciliation recorder. */
export type CharacterProjectionRefresh = {
  refreshCharacterProjection: (
    session: CharactersSessionContext,
    input: { characterId: string; reason: CharacterProjectionRefreshReason }
  ) => CharacterStateReconciliation | null;
  reconciliationRecorder: Pick<CharacterReconciliationRecorder, 'record'>;
};

/** Refreshes the character's projection and records the reconciliation, if the refresh made one. */
export function refreshCharacterProjection(
  refresh: CharacterProjectionRefresh,
  session: CharactersSessionContext,
  characterId: string,
  reason: CharacterProjectionRefreshReason
): void {
  const reconciliation = refresh.refreshCharacterProjection(session, { characterId, reason });

  if (reconciliation) {
    refresh.reconciliationRecorder.record(session, { characterId, reconciliation });
  }
}
