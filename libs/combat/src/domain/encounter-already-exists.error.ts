/** An encounter id names one encounter for good: an active or ended encounter never restarts. */
export class EncounterAlreadyExistsError extends Error {
  override readonly name = 'EncounterAlreadyExistsError';

  constructor(readonly encounterId: string) {
    super(`Encounter already exists: ${encounterId}`);
  }
}
