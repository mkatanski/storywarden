import type { GameDb } from '@storywarden/core/database';
import { seedEncounter } from '@storywarden/core/testing';
import type { EncounterEntityRepository } from '../application/ports/encounter-entity.repository';
import type { InstantiatedEncounterEntity } from '../domain/encounter-entity.types';

/**
 * Brings an active wolf `input.id` into a new encounter of `input.sessionId`, which the entity
 * belongs to from then on, for specs that act on an encounter entity's state. Its encounter is
 * `encounter-of-<id>`.
 */
export function seedEncounterEntity(
  db: GameDb,
  entities: EncounterEntityRepository,
  input: { sessionId: string; id: string }
): InstantiatedEncounterEntity {
  const encounterId = seedEncounter(db, {
    sessionId: input.sessionId,
    id: `encounter-of-${input.id}`
  });

  return entities.create({
    id: input.id,
    encounterId,
    blueprintRef: { kind: 'creature', id: 'wolf' },
    displayName: 'Wolf',
    summary: ['Beast'],
    moduleState: {},
    status: 'active'
  });
}
