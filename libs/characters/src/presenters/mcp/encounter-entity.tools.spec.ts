import { describe, it, vi } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import type { EntityInstantiationService } from '../../application/encounter-entities/entity-instantiation.service';
import { EncounterEntityTools } from './encounter-entity.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedRuntimeState } from '../../testing/seed-runtime-state';

/** What the spec puts in place of the entity instantiation service's instantiate and remove. */
type EntityInstantiationStubs = {
  instantiate: EntityInstantiationService['instantiate'];
  remove: EntityInstantiationService['remove'];
};

/** A wolf in the encounter the input names, removed with its one combatant. */
const wolfStubs: EntityInstantiationStubs = {
  instantiate: (_campaign, input) => ({
    entity: {
      id: 'wolf_1',
      encounterId: input.encounterId,
      blueprintRef: input.blueprintRef,
      displayName: input.displayNameOverride ?? 'Wolf',
      summary: ['Beast', 'Fast hunter'],
      ...(input.sideKey ? { sideKey: input.sideKey } : {}),
      moduleState: {},
      status: 'active',
      createdAt: '2026-04-22T10:00:00.000Z',
      updatedAt: '2026-04-22T10:00:00.000Z'
    }
  }),
  remove: () => ({ entityId: 'wolf_1', removedCombatantIds: ['wolf_1'] })
};

/**
 * The encounter entity tools over the seeded session's event log and transactions, and the real
 * entity instantiation service with `stubs` in place of its instantiate and remove, whose spies it
 * returns.
 */
function setup(
  stubs: EntityInstantiationStubs = {
    instantiate: notStubbed('entityInstantiation.instantiate'),
    remove: notStubbed('entityInstantiation.remove')
  }
) {
  const seed = seedRuntimeState();
  const { entityInstantiation } = seed;
  const instantiate = vi
    .spyOn(entityInstantiation, 'instantiate')
    .mockImplementation(stubs.instantiate);
  const remove = vi.spyOn(entityInstantiation, 'remove').mockImplementation(stubs.remove);
  const tools = new EncounterEntityTools(entityInstantiation, seed.eventLog, seed.transaction);

  return {
    ...seed,
    instantiate,
    remove,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(seed.session)
  };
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
    const { registry, eventLog, sessionId, session, instantiate, remove } = setup(wolfStubs);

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

    expect(instantiate).toHaveBeenCalledWith(session, {
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayNameOverride: 'Hungry Wolf',
      sideKey: 'foes'
    });
    expect(remove).toHaveBeenCalledWith({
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
    const { registry, session, instantiate } = setup(wolfStubs);

    await registry.execute('instantiate_encounter_entity', {
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' }
    });

    expect(instantiate).toHaveBeenCalledWith(session, {
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' }
    });
  });

  it('rejects a whitespace-only reasonCode for remove_encounter_entity', async () => {
    const { registry, remove } = setup(wolfStubs);

    await expect(
      registry.execute('remove_encounter_entity', { entityId: 'wolf_1', reasonCode: '   ' })
    ).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool remove_encounter_entity: /
    );
    expect(remove).not.toHaveBeenCalled();
  });
});
