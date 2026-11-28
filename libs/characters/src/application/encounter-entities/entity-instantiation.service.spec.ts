import { describe, expect, it, vi } from 'vitest';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { createDatabase, runMigrations, type GameDatabase } from '@storywarden/core/database';
import { gameDatabaseOn, drizzleDatabaseOn } from '@storywarden/core/testing';
import { SqliteRulesRepository } from '@storywarden/rules/testing';
import { DrizzleEncounterEntityRepository } from '../../infrastructure/persistence/drizzle-encounter-entity.repository';
import { DrizzleRuntimeSubjectEffectRepository } from '../../infrastructure/persistence/drizzle-runtime-subject-effect.repository';
import { DrizzleRuntimeSubjectResourceRepository } from '../../infrastructure/persistence/drizzle-runtime-subject-resource.repository';
import { CombatantRemoval } from '../ports/combatant-removal.port';
import { EncounterEntitySeeder } from '../ports/encounter-entity-seeder.port';
import type { EncounterBlueprint } from '../../domain/encounter-entity.types';
import { charactersCampaign } from '../../testing/characters-contexts';
import { charactersSystem, StaticCharactersSystemSource } from '../../testing/characters-systems';
import { CompendiumBlueprints } from './compendium-blueprints';
import { EntityInstantiationService } from './entity-instantiation.service';

const campaign = charactersCampaign('campaign-1');

/** A combatant removal that removes the given combatants of any subject. */
class FixedCombatantRemoval extends CombatantRemoval {
  constructor(private readonly removedCombatantIds: string[] = []) {
    super();
  }

  override removeSubjectCombatants(): string[] {
    return this.removedCombatantIds;
  }
}

/** A seeder that hands each new entity and its blueprint to `onSeed`. */
class CallbackSeeder extends EncounterEntitySeeder {
  constructor(
    private readonly onSeed: (subject: RuntimeSubjectRef, blueprint: EncounterBlueprint) => void
  ) {
    super();
  }

  override seed(subject: RuntimeSubjectRef, blueprint: EncounterBlueprint): void {
    this.onSeed(subject, blueprint);
  }
}

/** Blueprints that resolve every ref to `blueprint`. */
function blueprintsOf(database: GameDatabase, blueprint: EncounterBlueprint) {
  const blueprints = new CompendiumBlueprints(
    new SqliteRulesRepository(database),
    new StaticCharactersSystemSource(charactersSystem())
  );

  vi.spyOn(blueprints, 'resolve').mockReturnValue(blueprint);
  return blueprints;
}

describe('EntityInstantiationService', () => {
  it('instantiates a creature blueprint into an encounter entity with stable source linkage', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const database = gameDatabaseOn(db);
    const drizzle = drizzleDatabaseOn(db);
    const entities = new DrizzleEncounterEntityRepository(drizzle);
    const resources = new DrizzleRuntimeSubjectResourceRepository(drizzle);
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
    const service = new EntityInstantiationService(
      entities,
      blueprintsOf(database, {
        name: 'Wolf',
        summary: ['Beast', 'Fast hunter'],
        moduleState: {
          challenge: '1/4'
        }
      }),
      new FixedCombatantRemoval(),
      resources,
      new DrizzleRuntimeSubjectEffectRepository(drizzle),
      new CallbackSeeder(seedSubjectState)
    );

    const result = service.instantiate(campaign, {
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
    const database = gameDatabaseOn(db);
    const drizzle = drizzleDatabaseOn(db);
    const entities = new DrizzleEncounterEntityRepository(drizzle);
    const resources = new DrizzleRuntimeSubjectResourceRepository(drizzle);
    const effects = new DrizzleRuntimeSubjectEffectRepository(drizzle);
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

    const combatants = new FixedCombatantRemoval(['wolf_1']);
    const removeSubjectCombatants = vi.spyOn(combatants, 'removeSubjectCombatants');
    const service = new EntityInstantiationService(
      entities,
      blueprintsOf(database, {
        name: 'Wolf',
        summary: ['Beast'],
        moduleState: {}
      }),
      combatants,
      resources,
      effects
    );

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
