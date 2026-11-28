/**
 * An effect whose definition rejects a conflict was applied to a subject whose exclusive slot
 * already holds an active effect.
 */
export class ExclusiveSlotOccupiedError extends Error {
  override readonly name = 'ExclusiveSlotOccupiedError';

  constructor(exclusiveSlotKey: string) {
    super(`Exclusive slot already occupied: ${exclusiveSlotKey}`);
  }
}
