/** The session has no encounter with the id: combat never started one under it there. */
export class EncounterNotFoundError extends Error {
  override readonly name = 'EncounterNotFoundError';

  constructor(readonly encounterId: string) {
    super(`Encounter not found: ${encounterId}`);
  }
}
