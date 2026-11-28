import type { CharacterStateReconciliation } from '../runtime-subject-state.types';

/**
 * A character's runtime state was brought in line with the pinned module and its sheet, as
 * `reconciliation` reports. Its resource changes are events of their own, before this one.
 */
export class CharacterStateReconciledEvent {
  constructor(
    readonly characterId: string,
    readonly reconciliation: CharacterStateReconciliation
  ) {}
}
