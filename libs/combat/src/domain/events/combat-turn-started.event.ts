/**
 * The combatant `combatantId` took the turn `turnNumber` of the encounter `encounterId` and became
 * its active combatant. Recorded as `turn_started`.
 */
export class CombatTurnStartedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly combatantId: string,
    readonly turnNumber: number
  ) {}
}
