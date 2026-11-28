import type { OwnedCollection } from '../../domain/owned-collection';
import type { CharacterOwnerRef } from '../../domain/owned-collection.types';

/**
 * Loads a character's owned collection, its items and prepared powers, and saves what its events
 * changed. The item and prepared power row ports stay the read side.
 */
export abstract class OwnedCollectionRepository {
  abstract load(owner: CharacterOwnerRef): OwnedCollection;
  /** Writes one statement per uncommitted event, in order. */
  abstract save(collection: OwnedCollection): void;
}
