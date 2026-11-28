/** The combatant has no open action slot with this key: it never opened, or it was consumed. */
export class ActionSlotNotOpenError extends Error {
  override readonly name = 'ActionSlotNotOpenError';

  constructor(readonly slotKey: string) {
    super(`Slot is not open: ${slotKey}`);
  }
}
