import type { CombatStateRepository } from '../../../application/ports/combat-state.repository';
import type { CombatSession } from '../../../domain/combat-session';
import { CombatantsDetachedEvent } from '../../../domain/events/combatants-detached.event';

/**
 * What characters' removal of encounter entities did to the session's encounters, one event per
 * encounter it changed. The removal deletes the entities' combatants from the projected state and
 * clears the active combatant when it was one of them, and writes no progression record, so only
 * the state knows: a combatant the replayed session holds but the state does not left, and an
 * active combatant the state no longer has was cleared. A combatant that came back since has a
 * row again and stays, but it does not get the active place back: the state's active combatant is
 * still empty, unless a later turn gave it to someone.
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
    const activeCombatantCleared =
      encounter.activeCombatantId !== null &&
      state.getEncounter(encounter.id)?.activeCombatantId === null;

    if (detached.length > 0 || activeCombatantCleared) {
      events.push(
        new CombatantsDetachedEvent(session.id, encounter.id, detached, activeCombatantCleared)
      );
    }
  }

  return events;
}
