/**
 * The combatant `combatantId` left the encounter `encounterId`: it stays in the roster as removed,
 * without action slots, and stops being the active combatant. Recorded as `combatant_removed`.
 */
export class CombatantRemovedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly combatantId: string
  ) {}
}
