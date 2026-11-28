/** No encounter entity has the id. */
export class EncounterEntityNotFoundError extends Error {
  override readonly name = 'EncounterEntityNotFoundError';

  constructor(entityId: string) {
    super(`Encounter entity not found: ${entityId}`);
  }
}
