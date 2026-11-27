import { describe, it, vi } from 'vitest';
import { expect } from '../support/expect.js';
import { EncounterEntityTools, type EncounterEntityToolsDeps } from '#tools/encounter-entities.js';
import { createToolRegistry } from '#tools/registry.js';
import { notStubbed } from './support/fakes.js';
import { seedRuntimeState } from './support/seed-runtime-state.js';

type InstantiateInput = Parameters<
  EncounterEntityToolsDeps['entityInstantiation']['instantiate']
>[0];

function createEntityInstantiation() {
  const instantiate = vi.fn((input: InstantiateInput) => ({
    entity: {
      id: 'wolf_1',
      encounterId: input.encounterId,
      blueprintRef: input.blueprintRef,
      displayName: input.displayNameOverride ?? 'Wolf',
      summary: ['Beast', 'Fast hunter'],
      ...(input.sideKey ? { sideKey: input.sideKey } : {}),
      moduleState: {},
      status: 'active' as const,
      createdAt: '2026-04-22T10:00:00.000Z',
      updatedAt: '2026-04-22T10:00:00.000Z'
    }
  }));
  const remove = vi.fn(() => ({ entityId: 'wolf_1', removedCombatantIds: ['wolf_1'] }));

  return { instantiate, remove };
}

/**
 * The encounter entity tools over the seeded session's event log and transactions, and the given
 * entity instantiation.
 */
function setup(
  entityInstantiation: EncounterEntityToolsDeps['entityInstantiation'] = {
    instantiate: notStubbed('entityInstantiation.instantiate'),
    remove: notStubbed('entityInstantiation.remove')
  }
) {
  const seed = seedRuntimeState();
  const tools = new EncounterEntityTools({
    sessionId: seed.sessionId,
    transaction: seed.transaction,
    eventLog: seed.eventLog,
    getEventMetadata: () => undefined,
    entityInstantiation
  });

  return { ...seed, registry: createToolRegistry([tools]) };
}

describe('encounter entity tools', () => {
  it('registers its tools in declaration order', () => {
    const { registry } = setup();

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'instantiate_encounter_entity',
      'remove_encounter_entity'
    ]);
  });

  it('records encounter entity instantiation and removal through the runtime event log', async () => {
    const entityInstantiation = createEntityInstantiation();
    const { registry, eventLog, sessionId } = setup(entityInstantiation);

    await expect(
      registry.execute('instantiate_encounter_entity', {
        encounterId: ' enc_1 ',
        blueprintRef: { kind: 'creature', id: 'wolf' },
        displayNameOverride: ' Hungry Wolf ',
        sideKey: ' foes '
      })
    ).resolves.toEqual({
      id: 'wolf_1',
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayName: 'Hungry Wolf',
      summary: ['Beast', 'Fast hunter'],
      sideKey: 'foes',
      moduleState: {},
      status: 'active',
      createdAt: '2026-04-22T10:00:00.000Z',
      updatedAt: '2026-04-22T10:00:00.000Z'
    });
    await expect(
      registry.execute('remove_encounter_entity', { entityId: ' wolf_1 ', reasonCode: ' fled ' })
    ).resolves.toEqual({ entityId: 'wolf_1', removedCombatantIds: ['wolf_1'] });

    expect(entityInstantiation.instantiate).toHaveBeenCalledWith({
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayNameOverride: 'Hungry Wolf',
      sideKey: 'foes'
    });
    expect(entityInstantiation.remove).toHaveBeenCalledWith({
      entityId: 'wolf_1',
      reasonCode: 'fled'
    });
    expect(eventLog.listRecent(sessionId, 2)).toEqual([
      expect.objectContaining({
        kind: 'encounter_entity_removed',
        payload: { entityId: 'wolf_1', removedCombatantIds: ['wolf_1'], reasonCode: 'fled' }
      }),
      expect.objectContaining({
        kind: 'encounter_entity_instantiated',
        payload: {
          entityId: 'wolf_1',
          encounterId: 'enc_1',
          blueprintRef: { kind: 'creature', id: 'wolf' },
          displayName: 'Hungry Wolf',
          summary: ['Beast', 'Fast hunter'],
          sideKey: 'foes'
        }
      })
    ]);
  });

  it('omits absent optional fields from the instantiation request', async () => {
    const entityInstantiation = createEntityInstantiation();
    const { registry } = setup(entityInstantiation);

    await registry.execute('instantiate_encounter_entity', {
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' }
    });

    expect(entityInstantiation.instantiate).toHaveBeenCalledWith({
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' }
    });
  });

  it('rejects a whitespace-only reasonCode for remove_encounter_entity', async () => {
    const entityInstantiation = createEntityInstantiation();
    const { registry } = setup(entityInstantiation);

    await expect(
      registry.execute('remove_encounter_entity', { entityId: 'wolf_1', reasonCode: '   ' })
    ).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool remove_encounter_entity: /
    );
    expect(entityInstantiation.remove).not.toHaveBeenCalled();
  });
});
