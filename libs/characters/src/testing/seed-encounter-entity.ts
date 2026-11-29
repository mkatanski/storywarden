import type { GameDb } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import type { InstantiatedEncounterEntity } from '../domain/encounter-entity.types';
import { DrizzleEncounterEntityRepository } from '../infrastructure/persistence/drizzle-encounter-entity.repository';

/**
 * Brings an active wolf `input.id` into the session `input.sessionId`, which it belongs to from
 * then on, as `instantiate_encounter_entity` does, for specs that act on an encounter entity or
 * name it as a subject. Its encounter is `input.encounterId`, or `encounter-of-<id>`, an id no
 * combat needs to have started.
 */
export function seedEncounterEntity(
  db: GameDb,
  input: { sessionId: string; id: string; encounterId?: string }
): InstantiatedEncounterEntity {
  return new DrizzleEncounterEntityRepository(drizzleDatabaseOn(db)).create({
    id: input.id,
    sessionId: input.sessionId,
    encounterId: input.encounterId ?? `encounter-of-${input.id}`,
    blueprintRef: { kind: 'creature', id: 'wolf' },
    displayName: 'Wolf',
    summary: ['Beast'],
    moduleState: {},
    status: 'active'
  });
}
