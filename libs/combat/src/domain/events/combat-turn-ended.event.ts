/**
 * The combatant `combatantId` ended the turn `turnNumber` of the encounter `encounterId`. It
 * changes no state: the combatant stays the active one until another turn starts. Recorded as
 * `turn_ended`.
 */
export class CombatTurnEndedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly combatantId: string,
    readonly turnNumber: number
  ) {}
}
