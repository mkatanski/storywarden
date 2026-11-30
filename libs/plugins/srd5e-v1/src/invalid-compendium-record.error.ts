/**
 * A compendium record lacks the data the srd5e_v1 provider reads from it, or a sheet uses a record
 * in a way its data does not allow, such as an item that is not armor in the armor slot.
 */
export class InvalidCompendiumRecordError extends Error {
  override readonly name = 'InvalidCompendiumRecordError';

  constructor(
    readonly kind: string,
    readonly id: string,
    problem: string
  ) {
    super(`The ${kind} "${id}" of the module's compendium ${problem}`);
  }
}
