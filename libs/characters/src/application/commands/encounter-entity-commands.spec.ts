import { afterEach, describe, it, vi } from 'vitest';
import { z } from 'zod';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import { seedEncounter, seedSession } from '@storywarden/core/testing';
import { expect } from '@storywarden/shared/testing';
import { withLookupCheck } from '../advancement/provider-registry';
import type { CompiledCharacterDerivedState } from '../ports/advancement-providers.port';
import { EvaluateEffectExpiryQuery } from '../queries/evaluate-effect-expiry.query';
import { GetRuntimeStateQuery } from '../queries/get-runtime-state.query';
import type { ResourceDefinition } from '../../domain/character-state.types';
import { EncounterBlueprintNotInstantiableError } from '../../domain/encounter-blueprint-not-instantiable.error';
import { EncounterEntityDerivedCacheError } from '../../domain/encounter-entity-derived-cache.error';
import { EncounterEntityInstantiatedEvent } from '../../domain/events/encounter-entity-instantiated.event';
import { EncounterEntityRemovedEvent } from '../../domain/events/encounter-entity-removed.event';
import { ResourceReconciledEvent } from '../../domain/events/resource-reconciled.event';
import { RuntimeSubjectStateDiscardedEvent } from '../../domain/events/runtime-subject-state-discarded.event';
import {
  closeCharacters,
  openCharacters,
  openCharactersSpec
} from '../../testing/characters-fixture';
import { charactersSystem, StaticAdvancementProviders } from '../../testing/characters-systems';
import { seedEncounterEntity } from '../../testing/seed-encounter-entity';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { ApplyEffectCommand } from './apply-effect.command';
import { ApplyRecoveryCommand } from './apply-recovery.command';
import { InstantiateEncounterEntityCommand } from './instantiate-encounter-entity.command';
import { RemoveEncounterEntityCommand } from './remove-encounter-entity.command';
import { RestoreResourceCommand } from './restore-resource.command';
import { SetResourceValueCommand } from './set-resource-value.command';
import { SpendResourceCommand } from './spend-resource.command';

afterEach(closeCharacters);

const wolfSubject = { kind: 'encounter_entity', id: 'wolf_1' } as const;

/**
 * Every runtime state command the seeded module (`stamina`, `brief_haste`, `breather`) accepts
 * for `subject`, and every query, as the runtime state, effect and recovery tools send them.
 */
function runtimeStateMessages(session: SessionContext, subject: RuntimeSubjectRef) {
  const resource = { subject, resourceId: 'stamina', reasonCode: 'bitten' };

  return {
    writes: [
      new SpendResourceCommand(session, { ...resource, amount: 1 }),
      new RestoreResourceCommand(session, { ...resource, amount: 1 }),
      new SetResourceValueCommand(session, { ...resource, value: 1 }),
      new ApplyEffectCommand(session, { subject, effectId: 'brief_haste', reasonCode: 'spell' }),
      new ApplyRecoveryCommand(session, {
        subject,
        recoveryId: 'breather',
        context: { elapsed: { unit: 'minute', amount: 10 }, interrupted: false },
        reasonCode: 'rest'
      })
    ],
    reads: {
      state: new GetRuntimeStateQuery(session, subject),
      expiry: new EvaluateEffectExpiryQuery(session, {
        subject,
        context: { kind: 'elapsed_time', unit: 'minute', amount: 1 }
      })
    }
  };
}

/**
 * The encounter entity commands on seeded runtime state, whose blueprints resolve every ref to a
 * wolf: the session's active encounter `enc_1` with an active `wolf_1`, which has an `hp` resource
 * and an active effect, and its ended encounter `enc_ended`; an earlier session of the campaign
 * with its wolf `wolf_earlier`; and a session of another campaign with its encounter
 * `enc_other_campaign` and its wolf `wolf_other_campaign`.
 */
async function setup() {
  const seed = seedRuntimeState();
  const fixture = await openCharacters(seed);
  const { encounterEntities, compendiumBlueprints, combatantRemoval } = seed.providers;
  const { db, sessionId } = seed;
  const earlierSessionId = 'session_earlier';
  const otherCampaignSessionId = seedSession(db, { campaignId: seed.otherCampaignId });

  vi.spyOn(compendiumBlueprints, 'resolve').mockReturnValue({
    name: 'Wolf',
    summary: ['Beast', 'Fast hunter'],
    moduleState: { challenge: '1/4' }
  });
  seedEncounter(db, { sessionId, id: 'enc_1' });
  seedEncounter(db, { sessionId, id: 'enc_ended', status: 'ended' });
  seedEncounterEntity(db, { sessionId, id: 'wolf_1', encounterId: 'enc_1' });
  // A campaign has one open session; its earlier ones are closed.
  db.prepare(
    "INSERT INTO sessions (id, campaign_id, title, status) VALUES (?, ?, ?, 'closed')"
  ).run(earlierSessionId, seed.campaignId, 'Earlier');
  seedEncounterEntity(db, { sessionId: earlierSessionId, id: 'wolf_earlier' });
  seedEncounter(db, { sessionId: otherCampaignSessionId, id: 'enc_other_campaign' });
  seedEncounterEntity(db, {
    sessionId: otherCampaignSessionId,
    id: 'wolf_other_campaign',
    encounterId: 'enc_other_campaign'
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
    expect(eventLog.listRecent(sessionId, 2)).toEqual([
      expect.objectContaining({
        kind: 'encounter_entity_resources_initialized',
        payload: {
          entityId: entity.id,
          resources: [{ resourceId: 'stamina', currentValue: 2, maxValue: 6, visibility: 'public' }]
        },
        visibility: 'public'
      }),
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
        sessionId,
        'enc_1',
        { kind: 'creature', id: 'wolf' },
        'Hungry Wolf',
        ['Beast', 'Fast hunter'],
        'foes',
        { challenge: '1/4' }
      ),
      new ResourceReconciledEvent(
        { kind: 'encounter_entity', id: entity.id },
        'stamina',
        2,
        6,
        'public'
      )
    ]);
  });

  it("starts a new entity's resources as the module defines them, without effects", async () => {
    const { commandBus, session, resourceRepo, effectRepo } = await setup();

    const entity = await commandBus.execute(
      new InstantiateEncounterEntityCommand(session, {
        encounterId: 'enc_1',
        blueprintRef: { kind: 'creature', id: 'wolf' }
      })
    );
    const subject = { kind: 'encounter_entity', id: entity.id } as const;

    expect(entity.displayName).toBe('Wolf');
    expect(resourceRepo.listBySubject(subject)).toEqual([
      expect.objectContaining({
        subject,
        resourceId: 'stamina',
        currentValue: 2,
        maxValue: 6,
        visibility: 'public'
      })
    ]);
    expect(effectRepo.listBySubject(subject)).toEqual([]);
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

    expect(removeSubjectCombatants).toHaveBeenCalledWith(session, session.turn, wolfSubject);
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

  it.each(['wolf_9', 'wolf_earlier', 'wolf_other_campaign'])(
    'refuses to remove %s, unknown or of another session, and writes and publishes nothing',
    async (entityId) => {
      const { commandBus, session, sessionId, eventLog, published, combatantRemoval } =
        await setup();
      const removeSubjectCombatants = vi.spyOn(combatantRemoval, 'removeSubjectCombatants');

      await expect(
        commandBus.execute(
          new RemoveEncounterEntityCommand(session, { entityId, reasonCode: 'fled' })
        )
      ).rejects.toThrow(`Encounter entity not found: ${entityId}`);

      expect(removeSubjectCombatants).not.toHaveBeenCalled();
      expect(eventLog.listRecent(sessionId, 10)).toEqual([]);
      expect(published).toEqual([]);
    }
  );

  it('instantiates into an encounter no combat has started yet, which combat may start later', async () => {
    const { commandBus, session, published } = await setup();

    await expect(
      commandBus.execute(
        new InstantiateEncounterEntityCommand(session, {
          encounterId: 'enc_not_started',
          blueprintRef: { kind: 'creature', id: 'wolf' }
        })
      )
    ).resolves.toMatchObject({ encounterId: 'enc_not_started', status: 'active' });
    expect(published).toEqual([
      expect.any(EncounterEntityInstantiatedEvent),
      expect.any(ResourceReconciledEvent)
    ]);
  });

  it.each([
    ['enc_other_campaign', 'Encounter belongs to another session: enc_other_campaign'],
    ['enc_ended', 'Encounter has ended: enc_ended']
  ])('refuses to instantiate into %s, and writes nothing', async (encounterId, message) => {
    const { commandBus, db, session, sessionId, eventLog, published } = await setup();
    const countEntities = () =>
      db.prepare('SELECT COUNT(*) AS count FROM instantiated_encounter_entities').get()?.count;
    const countResources = () =>
      db.prepare('SELECT COUNT(*) AS count FROM runtime_subject_resource_states').get()?.count;
    const entitiesBefore = countEntities();
    const resourcesBefore = countResources();

    await expect(
      commandBus.execute(
        new InstantiateEncounterEntityCommand(session, {
          encounterId,
          blueprintRef: { kind: 'creature', id: 'wolf' }
        })
      )
    ).rejects.toThrow(message);

    expect(countEntities()).toBe(entitiesBefore);
    expect(countResources()).toBe(resourcesBefore);
    expect(eventLog.listRecent(sessionId, 10)).toEqual([]);
    expect(published).toEqual([]);
  });

  it('refuses every runtime state write to a removed entity, and writes and logs nothing; its reads still answer', async () => {
    const { commandBus, queryBus, session, sessionId, eventLog, resourceRepo, effectRepo } =
      await setup();

    await commandBus.execute(
      new RemoveEncounterEntityCommand(session, { entityId: 'wolf_1', reasonCode: 'fled' })
    );

    const { writes, reads } = runtimeStateMessages(session, wolfSubject);

    for (const command of writes) {
      await expect(commandBus.execute(command)).rejects.toThrow(
        'Encounter entity was removed: wolf_1. A removed entity takes no further part in play; ' +
          'to bring the creature back, instantiate it again as a new encounter entity.'
      );
    }

    expect(resourceRepo.listBySubject(wolfSubject)).toEqual([]);
    expect(effectRepo.listBySubject(wolfSubject)).toEqual([]);
    expect(eventLog.listRecent(sessionId, 10).map((event) => event.kind)).toEqual([
      'encounter_entity_removed'
    ]);
    await expect(queryBus.execute(reads.state)).resolves.toEqual({
      subject: wolfSubject,
      resources: [],
      effects: []
    });
    await expect(queryBus.execute(reads.expiry)).resolves.toEqual({
      expiringEffectIds: [],
      durationUpdates: []
    });
  });

  it.each(['wolf_9', 'wolf_earlier', 'wolf_other_campaign'])(
    'refuses %s, unknown or of another session, in every runtime state command and query, and writes nothing',
    async (entityId) => {
      const { commandBus, queryBus, session, sessionId, eventLog, resourceRepo, effectRepo } =
        await setup();
      const subject = { kind: 'encounter_entity', id: entityId } as const;
      const { writes, reads } = runtimeStateMessages(session, subject);

      for (const command of writes) {
        await expect(commandBus.execute(command)).rejects.toThrow(
          `Encounter entity not found: ${entityId}`
        );
      }

      for (const query of [reads.state, reads.expiry]) {
        await expect(queryBus.execute(query)).rejects.toThrow(
          `Encounter entity not found: ${entityId}`
        );
      }

      expect(resourceRepo.listBySubject(subject)).toEqual([]);
      expect(effectRepo.listBySubject(subject)).toEqual([]);
      expect(eventLog.listRecent(sessionId, 10)).toEqual([]);
    }
  );
});

/**
 * A provider that gives a creature the hit points of its module state as its maximum, and fails
 * for a creature whose module state has none.
 */
const hitPointsProvider = withLookupCheck({
  id: 'hit_points_provider',
  version: '1',
  lookupSchema: z.object({}),
  compile(): CompiledCharacterDerivedState {
    throw new Error('No character is compiled here.');
  },
  encounterEntityDerivedCache: ({ moduleState }) => {
    if (typeof moduleState.hp !== 'number') {
      throw new Error('the record has no hit points');
    }

    return { defense: { hitPointsMax: moduleState.hp } };
  }
});

/** A resource read at `path` in the entity's derived cache, its initial and maximum value alike. */
function derivedResource(id: string, path: string): ResourceDefinition {
  const pointer = { kind: 'character_pointer', source: 'derived_cache', path, default: 0 } as const;

  return { id, visibility: 'public', initialValue: pointer, maxValue: pointer };
}

/**
 * A campaign whose module defines `resources` and names `hitPointsProvider`, where every blueprint
 * is a skeleton whose module state holds 13 hit points and a morale of 7, unless `moduleState`
 * says otherwise.
 */
async function openCrypt(
  resources: ResourceDefinition[],
  moduleState: Record<string, unknown> = { hp: 13, morale: 7 }
) {
  const spec = await openCharactersSpec(
    charactersSystem({
      advancementDerivedActorState: {
        provider: hitPointsProvider.id,
        configPath: 'capabilities/advancement-derived-state.yaml',
        config: { canonicalAdvancementPath: '/mechanics/advancement' }
      },
      resources: { resources, recoveries: [] }
    }),
    {
      advancementProviders: new StaticAdvancementProviders({
        [hitPointsProvider.id]: hitPointsProvider
      }),
      rules: { advancementDerivedStateLookup: {} }
    }
  );

  vi.spyOn(spec.providers.compendiumBlueprints, 'resolve').mockReturnValue({
    name: 'Skeleton',
    summary: ['Undead'],
    moduleState
  });

  const instantiate = () =>
    spec.commandBus.execute(
      new InstantiateEncounterEntityCommand(spec.session, {
        encounterId: 'enc_crypt',
        blueprintRef: { kind: 'creature', id: 'skeleton' }
      })
    );

  return { ...spec, instantiate };
}

/** The instantiation of a skeleton in a crypt (`openCrypt`) whose module defines `resources`. */
async function instantiateSkeleton(resources: ResourceDefinition[]) {
  const crypt = await openCrypt(resources);
  const entity = await crypt.instantiate();

  return { ...crypt, entity, subject: { kind: 'encounter_entity', id: entity.id } as const };
}

describe("an encounter entity's resources", () => {
  it('start against its module state and derived cache, and are logged apart, with the most restrictive visibility', async () => {
    const { entity, subject, providers, eventLog, session } = await instantiateSkeleton([
      derivedResource('hit_points', '/defense/hitPointsMax'),
      {
        id: 'morale',
        visibility: 'gm_hidden',
        initialValue: { kind: 'character_pointer', source: 'module_sheet', path: '/morale' },
        maxValue: { kind: 'fixed', value: 5 }
      },
      derivedResource('spell_slot_1', '/resources/spellSlots/1')
    ]);
    const resources = [
      { resourceId: 'hit_points', currentValue: 13, maxValue: 13, visibility: 'public' },
      { resourceId: 'morale', currentValue: 5, maxValue: 5, visibility: 'gm_hidden' },
      { resourceId: 'spell_slot_1', currentValue: 0, maxValue: 0, visibility: 'public' }
    ];

    expect(entity).not.toHaveProperty('resources');
    expect(providers.runtimeSubjectResources.listBySubject(subject)).toEqual(
      resources.map((resource) => expect.objectContaining({ subject, ...resource }))
    );
    expect(eventLog.listRecent(session.sessionId, 2)).toEqual([
      expect.objectContaining({
        kind: 'encounter_entity_resources_initialized',
        payload: { entityId: entity.id, resources },
        visibility: 'gm_hidden'
      }),
      expect.objectContaining({
        kind: 'encounter_entity_instantiated',
        payload: {
          entityId: entity.id,
          encounterId: 'enc_crypt',
          blueprintRef: { kind: 'creature', id: 'skeleton' },
          displayName: 'Skeleton',
          summary: ['Undead']
        },
        visibility: 'public'
      })
    ]);
  });

  it("refuse the instantiation when the module's provider cannot compute the entity's derived cache, and nothing is written", async () => {
    const { instantiate, db, eventLog, session, published } = await openCrypt(
      [derivedResource('hit_points', '/defense/hitPointsMax')],
      { morale: 7 }
    );
    const countRows = (table: string) =>
      db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count;

    const refusal = await instantiate().then(
      () => null,
      (error: unknown) => error
    );

    // The message names the blueprint and the provider, never the id of the entity it rolled back.
    expect(refusal).toBeInstanceOf(EncounterBlueprintNotInstantiableError);
    expect(refusal).toMatchObject({
      blueprintRef: { kind: 'creature', id: 'skeleton' },
      message:
        'Cannot instantiate creature skeleton: advancement provider hit_points_provider cannot ' +
        'compute its derived cache: the record has no hit points. No encounter entity was ' +
        "created. Instantiate another creature, or tell the campaign's owner that the module's " +
        'creature record "skeleton" needs fixing.',
      cause: expect.any(EncounterEntityDerivedCacheError)
    });
    expect(countRows('instantiated_encounter_entities')).toBe(0);
    expect(countRows('runtime_subject_resource_states')).toBe(0);
    expect(eventLog.listRecent(session.sessionId, 10)).toEqual([]);
    expect(published).toEqual([]);
  });

  it('start none when the module defines none, and only the instantiation is logged', async () => {
    const { subject, providers, eventLog, session } = await instantiateSkeleton([]);

    expect(providers.runtimeSubjectResources.listBySubject(subject)).toEqual([]);
    expect(eventLog.listRecent(session.sessionId, 10).map((event) => event.kind)).toEqual([
      'encounter_entity_instantiated'
    ]);
  });
});
