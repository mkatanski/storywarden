import type { EventPublisher } from '@nestjs/cqrs';
import type { Character } from '../../domain/character';
import type { OwnedCollection } from '../../domain/owned-collection';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';

/**
 * Publishes the events of a character, of the owned collections a change of it saved, and of its
 * runtime state, once the transaction that saved them committed, in that order.
 */
export function commitCharacterEvents(
  publisher: EventPublisher,
  character: Character,
  state: RuntimeSubjectState,
  collections: readonly OwnedCollection[] = []
): void {
  publisher.mergeObjectContext(character).commit();

  for (const collection of collections) {
    publisher.mergeObjectContext(collection).commit();
  }

  publisher.mergeObjectContext(state).commit();
}
