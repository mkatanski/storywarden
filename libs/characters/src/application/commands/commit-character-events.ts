import type { EventPublisher } from '@nestjs/cqrs';
import type { Character } from '../../domain/character';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';

/**
 * Publishes the events of a character and of its runtime state, once the transaction that saved
 * them committed: the character's first, then its state's.
 */
export function commitCharacterEvents(
  publisher: EventPublisher,
  character: Character,
  state: RuntimeSubjectState
): void {
  publisher.mergeObjectContext(character).commit();
  publisher.mergeObjectContext(state).commit();
}
