/**
 * An encounter entity cannot be brought into the encounter: another session started it, or it
 * has ended, and an encounter id is never used again. Each case has its own factory.
 */
export class EncounterNotJoinableError extends Error {
  override readonly name = 'EncounterNotJoinableError';

  private constructor(
    message: string,
    readonly encounterId: string
  ) {
    super(message);
  }

  static ofAnotherSession(encounterId: string): EncounterNotJoinableError {
    return new EncounterNotJoinableError(
      `Encounter belongs to another session: ${encounterId}`,
      encounterId
    );
  }

  static ended(encounterId: string): EncounterNotJoinableError {
    return new EncounterNotJoinableError(`Encounter has ended: ${encounterId}`, encounterId);
  }
}
