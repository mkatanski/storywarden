import { afterEach, describe, it, vi } from 'vitest';
import { EventPublisher } from '@nestjs/cqrs';
import { expect } from '@storywarden/shared/testing';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { EncounterEntitySeeder } from '../ports/encounter-entity-seeder.port';
import type { EncounterBlueprint } from '../../domain/encounter-entity.types';
import { EncounterEntityInstantiatedEvent } from '../../domain/events/encounter-entity-instantiated.event';
import { EncounterEntityRemovedEvent } from '../../domain/events/encounter-entity-removed.event';
import { RuntimeSubjectStateDiscardedEvent } from '../../domain/events/runtime-subject-state-discarded.event';
import { closeCharacters, openCharacters } from '../../testing/characters-fixture';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { InstantiateEncounterEntityCommand } from './instantiate-encounter-entity.command';
import { InstantiateEncounterEntityHandler } from './instantiate-encounter-entity.handler';
import { RemoveEncounterEntityCommand } from './remove-encounter-entity.command';

afterEach(closeCharacters);

const wolfSubject = { kind: 'encounter_entity', id: 'wolf_1' } as const;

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

/**
 * The encounter entity commands on seeded runtime state, whose blueprints resolve every ref to a
 * wolf, and an active `wolf_1` in `enc_1` with an `hp` resource and an active effect.
 */
async function setup() {
  const seed = seedRuntimeState();
  const fixture = await openCharacters(seed);
  const { encounterEntities, compendiumBlueprints, combatantRemoval } = seed.providers;

  vi.spyOn(compendiumBlueprints, 'resolve').mockReturnValue({
    name: 'Wolf',
    summary: ['Beast', 'Fast hunter'],
    moduleState: { challenge: '1/4' }
  });
  encounterEntities.create({
    id: 'wolf_1',
    encounterId: 'enc_1',
    blueprintRef: { kind: 'creature', id: 'wolf' },
    displayName: 'Wolf',
    summary: ['Beast'],
    moduleState: {},
    status: 'active'
  });
  seed.resourceRepo.upsert({
    subject: wolfSubject,
    resourceId: 'hp',
    currentValue: 8,
    maxValue: 11,
    visibility: 'public'
  });
  seed.effectRepo.create({
    id: 'effect_1',
    subject: wolfSubject,
    effectId: 'pack_tactics',
    status: 'active',
    visibility: 'public',
    durationJson: JSON.stringify({ kind: 'indefinite' }),
    stateJson: '{}',
    appliedAt: '2026-04-22T10:00:00.000Z'
  });

  return { ...seed, ...fixture, encounterEntities, compendiumBlueprints, combatantRemoval };
}

describe('encounter entity commands', () => {
  it('instantiates a blueprint into an encounter entity, logs it and publishes its event', async () => {
    const { commandBus, session, sessionId, eventLog, published } = await setup();

    const entity = await commandBus.execute(
      new InstantiateEncounterEntityCommand(session, {
        encounterId: 'enc_1',
        blueprintRef: { kind: 'creature', id: 'wolf' },
        displayNameOverride: 'Hungry Wolf',
        sideKey: 'foes'
      })
    );

    expect(entity).toMatchObject({
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayName: 'Hungry Wolf',
      summary: ['Beast', 'Fast hunter'],
      sideKey: 'foes',
      moduleState: { challenge: '1/4' },
      status: 'active'
    });
    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'encounter_entity_instantiated',
        payload: {
          entityId: entity.id,
          encounterId: 'enc_1',
          blueprintRef: { kind: 'creature', id: 'wolf' },
          displayName: 'Hungry Wolf',
          summary: ['Beast', 'Fast hunter'],
          sideKey: 'foes'
        },
        visibility: 'public'
      })
    ]);
    expect(published).toEqual([
      new EncounterEntityInstantiatedEvent(
        entity.id,
        'enc_1',
        { kind: 'creature', id: 'wolf' },
        'Hungry Wolf',
        ['Beast', 'Fast hunter'],
        'foes',
        { challenge: '1/4' }
      )
    ]);
  });

  it("seeds a new entity's runtime state when a seeder is bound", async () => {
    const { moduleRef, session, providers, eventLog, transaction, resourceRepo } = await setup();
    const seedSubjectState = vi.fn((subject: RuntimeSubjectRef) => {
      resourceRepo.upsert({
        subject,
        resourceId: 'hp',
        currentValue: 11,
        maxValue: 11,
        visibility: 'public'
      });
    });
    const handler = new InstantiateEncounterEntityHandler(
      providers.encounterEntities,
      providers.compendiumBlueprints,
      eventLog,
      transaction,
      moduleRef.get(EventPublisher),
      new CallbackSeeder(seedSubjectState)
    );

    const entity = await handler.execute(
      new InstantiateEncounterEntityCommand(session, {
        encounterId: 'enc_1',
        blueprintRef: { kind: 'creature', id: 'wolf' }
      })
    );

    expect(entity.displayName).toBe('Wolf');
    expect(seedSubjectState).toHaveBeenCalledWith(
      { kind: 'encounter_entity', id: entity.id },
      expect.objectContaining({ name: 'Wolf' })
    );
    expect(resourceRepo.listBySubject({ kind: 'encounter_entity', id: entity.id })).toEqual([
      expect.objectContaining({ resourceId: 'hp', currentValue: 11, maxValue: 11 })
    ]);
  });

  it('removes the combatants and the runtime state with the entity, logs it and publishes the events', async () => {
    const {
      commandBus,
      session,
      sessionId,
      eventLog,
      published,
      encounterEntities,
      combatantRemoval,
      resourceRepo,
      effectRepo
    } = await setup();
    const removeSubjectCombatants = vi
      .spyOn(combatantRemoval, 'removeSubjectCombatants')
      .mockReturnValue(['wolf_1']);

    await expect(
      commandBus.execute(
        new RemoveEncounterEntityCommand(session, { entityId: 'wolf_1', reasonCode: 'fled' })
      )
    ).resolves.toEqual({ entityId: 'wolf_1', removedCombatantIds: ['wolf_1'] });

    expect(removeSubjectCombatants).toHaveBeenCalledWith('enc_1', wolfSubject);
    expect(resourceRepo.listBySubject(wolfSubject)).toEqual([]);
    expect(effectRepo.listActiveBySubject(wolfSubject)).toEqual([]);
    expect(encounterEntities.get('wolf_1')).toMatchObject({ id: 'wolf_1', status: 'removed' });
    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'encounter_entity_removed',
        payload: { entityId: 'wolf_1', removedCombatantIds: ['wolf_1'], reasonCode: 'fled' },
        visibility: 'public'
      })
    ]);
    expect(published).toEqual([
      new RuntimeSubjectStateDiscardedEvent(wolfSubject),
      new EncounterEntityRemovedEvent('wolf_1', 'enc_1', 'fled', ['wolf_1'])
    ]);
  });

  it('refuses an unknown entity, and writes and publishes nothing', async () => {
    const { commandBus, session, sessionId, eventLog, published, combatantRemoval } = await setup();
    const removeSubjectCombatants = vi.spyOn(combatantRemoval, 'removeSubjectCombatants');

    await expect(
      commandBus.execute(
        new RemoveEncounterEntityCommand(session, { entityId: 'wolf_9', reasonCode: 'fled' })
      )
    ).rejects.toThrow('Encounter entity not found: wolf_9');

    expect(removeSubjectCombatants).not.toHaveBeenCalled();
    expect(eventLog.listRecent(sessionId, 10)).toEqual([]);
    expect(published).toEqual([]);
  });
});
