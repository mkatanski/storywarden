import { describe, expect, it, vi } from 'vitest';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteEncounterEntityRepository } from '#domains/actors/encounter-entities/encounter-entity-repository.js';
import { SqliteRuntimeSubjectEffectRepository } from '#domains/actors/state/runtime-subject-effect-repository.js';
import { SqliteRuntimeSubjectResourceRepository } from '#domains/actors/state/runtime-subject-resource-repository.js';
import { EntityInstantiationService } from '#domains/actors/encounter-entities/service.js';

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
      resolveBlueprint: () => ({
        name: 'Wolf',
        summary: ['Beast', 'Fast hunter'],
        moduleState: {
          challenge: '1/4'
        }
      }),
      seedSubjectState,
      removeCombatantsForSubject: () => [],
      clearResources: (subject) => {
        resources.deleteBySubject(subject);
      },
      clearEffects: () => undefined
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

    const removeCombatantsForSubject = vi.fn(() => ['wolf_1']);
    const service = new EntityInstantiationService({
      entities,
      resolveBlueprint: () => ({
        name: 'Wolf',
        summary: ['Beast'],
        moduleState: {}
      }),
      seedSubjectState: () => undefined,
      removeCombatantsForSubject,
      clearResources: (subject) => {
        resources.deleteBySubject(subject);
      },
      clearEffects: (subject) => {
        effects.deleteBySubject(subject);
      }
    });

    expect(service.remove({ entityId: 'wolf_1', reasonCode: 'fled' })).toEqual({
      entityId: 'wolf_1',
      removedCombatantIds: ['wolf_1']
    });
    expect(removeCombatantsForSubject).toHaveBeenCalledWith({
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
