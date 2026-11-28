import type { CombatStateRepository } from '../../../application/ports/combat-state.repository';
import type { CombatSession } from '../../../domain/combat-session';
import { CombatantsDetachedEvent } from '../../../domain/events/combatants-detached.event';

/**
 * The combatants of the session's encounters that the projected state no longer holds, one event
 * per encounter. Characters' removal of an encounter entity deletes the entity's combatants from
 * the projected state and writes no progression record, so only the state knows they left. A
 * combatant that came back since has a row again and stays.
 */
export function detachedCombatants(
  session: CombatSession,
  state: CombatStateRepository
): CombatantsDetachedEvent[] {
  const events: CombatantsDetachedEvent[] = [];

  for (const encounter of session.encounters) {
    const stored = new Set(
      state.listEncounterCombatants(encounter.id).map((combatant) => combatant.combatantId)
    );
    const detached = encounter.combatants
      .map((combatant) => combatant.id)
      .filter((combatantId) => !stored.has(combatantId));

    if (detached.length > 0) {
      events.push(new CombatantsDetachedEvent(session.id, encounter.id, detached));
    }
  }

  return events;
}
