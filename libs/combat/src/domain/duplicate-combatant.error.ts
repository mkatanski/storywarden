/** A combatant id names one combatant of an encounter. Each rule has its own factory. */
export class DuplicateCombatantError extends Error {
  override readonly name = 'DuplicateCombatantError';

  private constructor(
    message: string,
    readonly combatantId: string
  ) {
    super(message);
  }

  /** A `start_combat` roster names each combatant id once. */
  static inStartingRoster(combatantId: string): DuplicateCombatantError {
    return new DuplicateCombatantError(
      `Duplicate combatant id in the start_combat roster: ${combatantId}`,
      combatantId
    );
  }

  /**
   * A new combatant cannot take the id of one in the encounter's roster, whether that one is
   * active, defeated or removed.
   */
  static inEncounter(encounterId: string, combatantId: string): DuplicateCombatantError {
    return new DuplicateCombatantError(
      `Encounter ${encounterId} already has a combatant with id ${combatantId}`,
      combatantId
    );
  }
}
