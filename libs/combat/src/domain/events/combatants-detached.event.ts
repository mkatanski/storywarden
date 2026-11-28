/**
 * Characters removed encounter entities of the encounter `encounterId`, through combat's
 * `CombatantRemover`, which changes the projected state and writes no progression record: the
 * combatants `combatantIds` left the roster without a trace, and when the active combatant was one
 * of the removed ones, the encounter lost its active combatant (`activeCombatantCleared`), even if
 * that id joined again since. The session's repository reads both from the projected state when it
 * loads the session and replays this event last, so the session decides on the encounter the
 * tools show.
 */
export class CombatantsDetachedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly combatantIds: readonly string[],
    readonly activeCombatantCleared: boolean
  ) {}
}
