import type {
  CharacterReconciliationRecorder,
  CharacterStateReconciliation
} from '#domains/actors/index.js';

// The character projection refresh that the owned item and power tools run after each mutation of
// a character's owned runtime collections.

export type CharacterProjectionRefreshReason =
  'owned_item_granted' | 'owned_item_location_changed' | 'power_prepared' | 'power_unprepared';

/** What `refreshCharacterProjection` uses: the refresh itself, and the reconciliation recorder. */
export type CharacterProjectionRefresh = {
  refreshCharacterProjection: (input: {
    characterId: string;
    reason: CharacterProjectionRefreshReason;
  }) => CharacterStateReconciliation | null;
  reconciliationRecorder: Pick<CharacterReconciliationRecorder, 'record'>;
};

/** Refreshes the character's projection and records the reconciliation, if the refresh made one. */
export function refreshCharacterProjection(
  refresh: CharacterProjectionRefresh,
  characterId: string,
  reason: CharacterProjectionRefreshReason
): void {
  const reconciliation = refresh.refreshCharacterProjection({ characterId, reason });

  if (reconciliation) {
    refresh.reconciliationRecorder.record({ characterId, reconciliation });
  }
}
