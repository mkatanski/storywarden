import { describe, expect, it, vi } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { SqliteEncounterEntityRepository } from '../../infrastructure/persistence/sqlite-encounter-entity.repository';
import { SqliteRuntimeSubjectEffectRepository } from '../../infrastructure/persistence/sqlite-runtime-subject-effect.repository';
import { SqliteRuntimeSubjectResourceRepository } from '../../infrastructure/persistence/sqlite-runtime-subject-resource.repository';
import { EntityInstantiationService } from './entity-instantiation.service';

describe('EntityInstantiationService', () => {
  it('instantiates a creature blueprint into an encounter entity with stable source linkage', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const entities = new SqliteEncounterEntityRepository(db);
    const resources = new SqliteRuntimeSubjectResourceRepository(db);
    const seedSubjectState = vi.fn(
      (subject: { kind: 'character' | 'encounter_entity'; id: string }) => {
        if (subject.kind !== 'encounter_entity') {
          throw new Error(`Unexpected subject kind: ${subject.kind}`);
        }

        resources.upsert({
          subject,
          resourceId: 'hp',
          currentValue: 11,
          maxValue: 11,
          visibility: 'public'
        });
      }
    );
    const service = new EntityInstantiationService({
      entities,
      blueprints: {
        resolve: () => ({
          name: 'Wolf',
          summary: ['Beast', 'Fast hunter'],
          moduleState: {
            challenge: '1/4'
          }
        })
      },
      combatants: { removeSubjectCombatants: () => [] },
      resources,
      effects: { deleteBySubject: () => undefined },
      seeder: { seed: seedSubjectState }
    });

    const result = service.instantiate({
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayNameOverride: 'Hungry Wolf',
      sideKey: 'foes'
    });

    expect(result.entity).toMatchObject({
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayName: 'Hungry Wolf',
      summary: ['Beast', 'Fast hunter'],
      sideKey: 'foes',
      moduleState: {
        challenge: '1/4'
      },
      status: 'active'
    });
    expect(seedSubjectState).toHaveBeenCalledWith(
      { kind: 'encounter_entity', id: result.entity.id },
      expect.objectContaining({
        name: 'Wolf'
      })
    );
    expect(resources.listBySubject({ kind: 'encounter_entity', id: result.entity.id })).toEqual([
      expect.objectContaining({
        resourceId: 'hp',
        currentValue: 11,
        maxValue: 11
      })
    ]);
  });

  it('removes encounter membership and subject-scoped state on despawn', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const entities = new SqliteEncounterEntityRepository(db);
    const resources = new SqliteRuntimeSubjectResourceRepository(db);
    const effects = new SqliteRuntimeSubjectEffectRepository(db);
    const entity = entities.create({
      id: 'wolf_1',
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayName: 'Wolf',
      summary: ['Beast'],
      moduleState: {},
      status: 'active'
    });

    resources.upsert({
      subject: { kind: 'encounter_entity', id: entity.id },
      resourceId: 'hp',
      currentValue: 8,
      maxValue: 11,
      visibility: 'public'
    });
    effects.create({
      id: 'effect_1',
      subject: { kind: 'encounter_entity', id: entity.id },
      effectId: 'pack_tactics',
      status: 'active',
      visibility: 'public',
      durationJson: JSON.stringify({ kind: 'permanent' }),
      stateJson: '{}',
      appliedAt: '2026-04-22T10:00:00.000Z'
    });

    const removeSubjectCombatants = vi.fn(() => ['wolf_1']);
    const service = new EntityInstantiationService({
      entities,
      blueprints: {
        resolve: () => ({
          name: 'Wolf',
          summary: ['Beast'],
          moduleState: {}
        })
      },
      combatants: { removeSubjectCombatants },
      resources,
      effects
    });

    expect(service.remove({ entityId: 'wolf_1', reasonCode: 'fled' })).toEqual({
      entityId: 'wolf_1',
      removedCombatantIds: ['wolf_1']
    });
    expect(removeSubjectCombatants).toHaveBeenCalledWith('enc_1', {
      kind: 'encounter_entity',
      id: 'wolf_1'
    });
    expect(resources.listBySubject({ kind: 'encounter_entity', id: 'wolf_1' })).toEqual([]);
    expect(effects.listActiveBySubject({ kind: 'encounter_entity', id: 'wolf_1' })).toEqual([]);
    expect(entities.get('wolf_1')).toMatchObject({
      id: 'wolf_1',
      status: 'removed'
    });
  });
});
