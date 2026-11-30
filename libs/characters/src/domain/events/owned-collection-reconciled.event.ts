import type {
  CharacterCollectionsReconciliation,
  CharacterOwnerRef
} from '../owned-collection.types';

/**
 * A reconciliation brought `owner`'s collection in line with the character's reloaded sheet: the
 * items it moved back to carried and the powers it unprepared, each also an event of its own.
 */
export class OwnedCollectionReconciledEvent {
  constructor(
    readonly owner: CharacterOwnerRef,
    readonly reconciliation: CharacterCollectionsReconciliation
  ) {}
}
