/** No encounter entity has the id, or the entity belongs to another session. */
export class EncounterEntityNotFoundError extends Error {
  override readonly name = 'EncounterEntityNotFoundError';

  constructor(entityId: string) {
    super(`Encounter entity not found: ${entityId}`);
  }
}
