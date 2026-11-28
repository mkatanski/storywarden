/**
 * The combatants `combatantIds` left the roster of the encounter `encounterId` without a trace:
 * characters removed the encounter entity they stood for, through combat's `CombatantRemover`,
 * which takes them out of the projected state and writes no progression record. The session's
 * repository finds them missing from that state when it loads the session and replays this event
 * last, so the session decides on the roster the tools show.
 */
export class CombatantsDetachedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly combatantIds: readonly string[]
  ) {}
}
