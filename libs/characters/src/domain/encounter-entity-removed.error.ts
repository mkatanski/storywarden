/**
 * The session removed the encounter entity, so it takes no further part in play: a write that
 * names it, such as bringing it into combat, is refused. Reads still find it, and the creature
 * comes back only as a new entity.
 */
export class EncounterEntityRemovedError extends Error {
  override readonly name = 'EncounterEntityRemovedError';

  constructor(readonly entityId: string) {
    super(
      `Encounter entity was removed: ${entityId}. A removed entity takes no further part in play; ` +
        'to bring the creature back, instantiate it again as a new encounter entity.'
    );
  }
}
