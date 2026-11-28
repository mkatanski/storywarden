import { afterEach, describe, it, vi } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { createToolRegistry } from '@storywarden/core/mcp';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';
import { InstantiateEncounterEntityCommand } from '../../application/commands/instantiate-encounter-entity.command';
import { InstantiateEncounterEntityHandler } from '../../application/commands/instantiate-encounter-entity.handler';
import { RemoveEncounterEntityCommand } from '../../application/commands/remove-encounter-entity.command';
import { RemoveEncounterEntityHandler } from '../../application/commands/remove-encounter-entity.handler';
import type { InstantiatedEncounterEntity } from '../../domain/encounter-entity.types';
import { closeCharacters, openCharacters } from '../../testing/characters-fixture';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { EncounterEntityTools } from './encounter-entity.tools';

afterEach(closeCharacters);

const wolf: InstantiatedEncounterEntity = {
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
};

/** The encounter entity tools over handlers whose `execute` throws until a test replaces it. */
async function setup() {
  const seed = seedRuntimeState();
  const { moduleRef } = await openCharacters({
    ...seed,
    eventLog: createFakeEventLog(),
    transaction: new PassThroughTransactionRunner()
  });
  const instantiate = vi
    .spyOn(moduleRef.get(InstantiateEncounterEntityHandler), 'execute')
    .mockImplementation(notStubbed('InstantiateEncounterEntityHandler.execute'));
  const remove = vi
    .spyOn(moduleRef.get(RemoveEncounterEntityHandler), 'execute')
    .mockImplementation(notStubbed('RemoveEncounterEntityHandler.execute'));

  return {
    session: seed.session,
    instantiate,
    remove,
    registry: createToolRegistry([moduleRef.get(EncounterEntityTools)], {
      turnContextAvailable: true
    }).forSession(seed.session)
  };
}

describe('encounter entity tools', () => {
  it('registers its tools in declaration order', async () => {
    const { registry } = await setup();

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'instantiate_encounter_entity',
      'remove_encounter_entity'
    ]);
  });

  it('dispatches the instantiation and the removal with the trimmed input', async () => {
    const { registry, session, instantiate, remove } = await setup();
    instantiate.mockResolvedValue(wolf);
    remove.mockResolvedValue({ entityId: 'wolf_1', removedCombatantIds: ['wolf_1'] });

    await expect(
      registry.execute('instantiate_encounter_entity', {
        encounterId: ' enc_1 ',
        blueprintRef: { kind: 'creature', id: 'wolf' },
        displayNameOverride: ' Hungry Wolf ',
        sideKey: ' foes '
      })
    ).resolves.toEqual(wolf);
    await expect(
      registry.execute('remove_encounter_entity', { entityId: ' wolf_1 ', reasonCode: ' fled ' })
    ).resolves.toEqual({ entityId: 'wolf_1', removedCombatantIds: ['wolf_1'] });

    expect(instantiate).toHaveBeenCalledWith(
      new InstantiateEncounterEntityCommand(session, {
        encounterId: 'enc_1',
        blueprintRef: { kind: 'creature', id: 'wolf' },
        displayNameOverride: 'Hungry Wolf',
        sideKey: 'foes'
      })
    );
    expect(remove).toHaveBeenCalledWith(
      new RemoveEncounterEntityCommand(session, { entityId: 'wolf_1', reasonCode: 'fled' })
    );
  });

  it('omits absent optional fields from the instantiation request', async () => {
    const { registry, session, instantiate } = await setup();
    instantiate.mockResolvedValue(wolf);

    await registry.execute('instantiate_encounter_entity', {
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' }
    });

    expect(instantiate.mock.calls[0]?.[0]).toStrictEqual(
      new InstantiateEncounterEntityCommand(session, {
        encounterId: 'enc_1',
        blueprintRef: { kind: 'creature', id: 'wolf' }
      })
    );
  });

  it('rejects a whitespace-only reasonCode for remove_encounter_entity', async () => {
    const { registry, remove } = await setup();

    await expect(
      registry.execute('remove_encounter_entity', { entityId: 'wolf_1', reasonCode: '   ' })
    ).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool remove_encounter_entity: /
    );
    expect(remove).not.toHaveBeenCalled();
  });
});
