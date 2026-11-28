/**
 * The combatant `combatantId` of the encounter `encounterId` may use its action slot `slotKey`.
 * Recorded as `action_slot_opened`, scoped to the combatant.
 */
export class ActionSlotOpenedEvent {
  constructor(
    readonly sessionId: string,
    readonly encounterId: string,
    readonly combatantId: string,
    readonly slotKey: string
  ) {}
}
