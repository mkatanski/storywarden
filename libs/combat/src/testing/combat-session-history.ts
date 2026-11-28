import type { IEvent } from '@nestjs/cqrs';
import { CombatSession } from '../domain/combat-session';

/** The id of the session the aggregate specs replay. */
export const historySessionId = 'session_1';

/**
 * A combat session replayed from `events`, the first at position 1: the "given" of an aggregate
 * spec. Its uncommitted events are the ones a command applies after it.
 */
export function givenHistory(...events: IEvent[]): CombatSession {
  const combat = new CombatSession(historySessionId);

  combat.loadFromHistory(events.map((event, index) => ({ position: index + 1, event })));

  return combat;
}
