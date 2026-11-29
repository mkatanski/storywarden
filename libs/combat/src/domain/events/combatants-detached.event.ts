/**
 * Characters removed the encounter entity that the combatants `combatantIds` of the encounter
 * `encounterId` stand for: they left the roster without a trace, with their action slots. When
 * the active combatant was one of them, the encounter lost its active combatant and kept its turn
 * number (`activeCombatantCleared`); a combatant that joins again with one of those ids does not
 * get the place back. Recorded as `combatants_detached`.
 */
export class CombatantsDetachedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly combatantIds: readonly string[],
    readonly activeCombatantCleared: boolean
  ) {}
}
