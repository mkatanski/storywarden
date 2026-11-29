import { afterEach, describe, it, vi } from 'vitest';
import { seedEncounter, seedSession } from '@storywarden/core/testing';
import { expect } from '@storywarden/shared/testing';
import { EncounterEntityInstantiatedEvent } from '../../domain/events/encounter-entity-instantiated.event';
import { EncounterEntityRemovedEvent } from '../../domain/events/encounter-entity-removed.event';
import { RuntimeSubjectStateDiscardedEvent } from '../../domain/events/runtime-subject-state-discarded.event';
import { closeCharacters, openCharacters } from '../../testing/characters-fixture';
import { seedEncounterEntity } from '../../testing/seed-encounter-entity';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { InstantiateEncounterEntityCommand } from './instantiate-encounter-entity.command';
import { RemoveEncounterEntityCommand } from './remove-encounter-entity.command';

afterEach(closeCharacters);

const wolfSubject = { kind: 'encounter_entity', id: 'wolf_1' } as const;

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
        sessionId,
        'enc_1',
        { kind: 'creature', id: 'wolf' },
        'Hungry Wolf',
        ['Beast', 'Fast hunter'],
        'foes',
        { challenge: '1/4' }
      )
    ]);
  });

  it('starts a new entity without runtime state', async () => {
    const { commandBus, session, resourceRepo, effectRepo } = await setup();

    const entity = await commandBus.execute(
      new InstantiateEncounterEntityCommand(session, {
        encounterId: 'enc_1',
        blueprintRef: { kind: 'creature', id: 'wolf' }
      })
    );
    const subject = { kind: 'encounter_entity', id: entity.id } as const;

    expect(entity.displayName).toBe('Wolf');
    expect(resourceRepo.listBySubject(subject)).toEqual([]);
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

    expect(removeSubjectCombatants).toHaveBeenCalledWith(
      session,
      session.turn,
      'enc_1',
      wolfSubject
    );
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
    expect(published).toHaveLength(1);
  });

  it.each([
    ['enc_other_campaign', 'Encounter belongs to another session: enc_other_campaign'],
    ['enc_ended', 'Encounter has ended: enc_ended']
  ])('refuses to instantiate into %s, and writes nothing', async (encounterId, message) => {
    const { commandBus, db, session, sessionId, eventLog, published } = await setup();
    const countEntities = () =>
      db.prepare('SELECT COUNT(*) AS count FROM instantiated_encounter_entities').get()?.count;
    const entitiesBefore = countEntities();

    await expect(
      commandBus.execute(
        new InstantiateEncounterEntityCommand(session, {
          encounterId,
          blueprintRef: { kind: 'creature', id: 'wolf' }
        })
      )
    ).rejects.toThrow(message);

    expect(countEntities()).toBe(entitiesBefore);
    expect(eventLog.listRecent(sessionId, 10)).toEqual([]);
    expect(published).toEqual([]);
  });
});
