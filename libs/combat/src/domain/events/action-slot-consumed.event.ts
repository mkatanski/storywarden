/**
 * The combatant `combatantId` of the encounter `encounterId` used its action slot `slotKey`.
 * Recorded as `action_slot_consumed`, scoped to the combatant.
 */
export class ActionSlotConsumedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly combatantId: string,
    readonly slotKey: string
  ) {}
}
