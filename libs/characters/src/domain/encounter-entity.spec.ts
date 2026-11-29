import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { EncounterEntity } from './encounter-entity';
import { EncounterEntityInstantiatedEvent } from './events/encounter-entity-instantiated.event';
import { EncounterEntityRemovedEvent } from './events/encounter-entity-removed.event';

const wolf = {
  id: 'wolf_1',
  encounterId: 'enc_1',
  blueprintRef: { kind: 'creature', id: 'wolf' },
  displayName: 'Wolf',
  summary: ['Beast'],
  moduleState: { challenge: '1/4' }
};

describe('EncounterEntity', () => {
  it('brings a blueprint in as an active entity, a runtime subject of its own', () => {
    const entity = EncounterEntity.instantiate({
      ...wolf,
      sessionId: 'session_1',
      sideKey: 'foes'
    });

    expect(entity.status).toBe('active');
    expect(entity.encounterId).toBe('enc_1');
    expect(entity.subject).toEqual({ kind: 'encounter_entity', id: 'wolf_1' });
    expect(entity.getUncommittedEvents()).toEqual([
      new EncounterEntityInstantiatedEvent(
        'wolf_1',
        'session_1',
        'enc_1',
        { kind: 'creature', id: 'wolf' },
        'Wolf',
        ['Beast'],
        'foes',
        { challenge: '1/4' }
      )
    ]);
  });

  it('is removed with the combatants that left its encounter, and may be removed again', () => {
    const entity = EncounterEntity.restore({
      ...wolf,
      status: 'active',
      createdAt: '2026-04-22T10:00:00.000Z',
      updatedAt: '2026-04-22T10:00:00.000Z'
    });

    entity.remove('fled', ['wolf_1']);
    entity.remove('fled', []);

    expect(entity.status).toBe('removed');
    expect(entity.getUncommittedEvents()).toEqual([
      new EncounterEntityRemovedEvent('wolf_1', 'enc_1', 'fled', ['wolf_1']),
      new EncounterEntityRemovedEvent('wolf_1', 'enc_1', 'fled', [])
    ]);
  });
});
