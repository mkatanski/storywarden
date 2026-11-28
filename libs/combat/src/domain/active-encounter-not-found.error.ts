/** The session has no active encounter with the requested id: it never started there, or ended. */
export class ActiveEncounterNotFoundError extends Error {
  override readonly name = 'ActiveEncounterNotFoundError';

  constructor(readonly encounterId: string) {
    super(`Active encounter not found: ${encounterId}`);
  }
}
