/**
 * The request names a combatant the encounter does not have, or one that no longer takes part in
 * it: the roster of a new encounter must hold its active combatant and every combatant its
 * initiative order ranks, and a turn, a removal or an action needs an active combatant.
 */
export class EncounterCombatantNotFoundError extends Error {
  override readonly name = 'EncounterCombatantNotFoundError';

  constructor(readonly combatantId: string) {
    super(`Encounter combatant not found: ${combatantId}`);
  }
}
