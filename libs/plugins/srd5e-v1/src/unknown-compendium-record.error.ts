/**
 * A sheet names a class, species, background, feature, item or skill that the pinned module's
 * compendium does not hold, so the srd5e_v1 provider cannot compile what it gives.
 */
export class UnknownCompendiumRecordError extends Error {
  override readonly name = 'UnknownCompendiumRecordError';

  constructor(
    readonly kind: string,
    readonly nameOrId: string
  ) {
    super(`The module's compendium has no ${kind} "${nameOrId}"`);
  }
}
