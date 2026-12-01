import { afterEach, describe, it, vi } from 'vitest';
import * as z from 'zod';
import { defined, expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { createToolRegistry } from '@storywarden/core/mcp';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';
import { RestoreResourceCommand } from '../../application/commands/restore-resource.command';
import { RestoreResourceHandler } from '../../application/commands/restore-resource.handler';
import { SetResourceValueCommand } from '../../application/commands/set-resource-value.command';
import { SetResourceValueHandler } from '../../application/commands/set-resource-value.handler';
import { SpendResourceCommand } from '../../application/commands/spend-resource.command';
import { SpendResourceHandler } from '../../application/commands/spend-resource.handler';
import { GetRuntimeStateHandler } from '../../application/queries/get-runtime-state.handler';
import { GetRuntimeStateQuery } from '../../application/queries/get-runtime-state.query';
import { RuntimeStateTools } from './runtime-state.tools';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { closeCharacters, openCharacters } from '../../testing/characters-fixture';

afterEach(closeCharacters);

const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

const subjectSchema = z.object({ kind: z.string(), id: z.string() });

const runtimeStateSchema = z.object({
  subject: subjectSchema,
  resources: z.array(z.object({ resourceId: z.string(), subject: subjectSchema })),
  effects: z.array(
    z.object({ id: z.string(), subject: subjectSchema, exclusiveSlotKey: z.string().optional() })
  )
});

const pcSubject = { kind: 'character', id: 'pc_1' } as const;

/** The runtime-state tools over seeded runtime state, through the real handlers. */
async function setupSeeded() {
  const seed = seedRuntimeState();
  const { moduleRef } = await openCharacters(seed);

  return {
    ...seed,
    registry: createToolRegistry([moduleRef.get(RuntimeStateTools)], {
      turnContextAvailable: true
    }).bind(seed.session)
  };
}

/**
 * The runtime-state tools over handlers whose `execute` throws until a test replaces it; it
 * returns those spies.
 */
async function setupFake() {
  const seed = seedRuntimeState();
  const { moduleRef } = await openCharacters({
    ...seed,
    eventLog: createFakeEventLog(),
    transaction: new PassThroughTransactionRunner()
  });
  const stubs = {
    getRuntimeState: vi
      .spyOn(moduleRef.get(GetRuntimeStateHandler), 'execute')
      .mockImplementation(notStubbed('GetRuntimeStateHandler.execute')),
    spendResource: vi
      .spyOn(moduleRef.get(SpendResourceHandler), 'execute')
      .mockImplementation(notStubbed('SpendResourceHandler.execute')),
    restoreResource: vi
      .spyOn(moduleRef.get(RestoreResourceHandler), 'execute')
      .mockImplementation(notStubbed('RestoreResourceHandler.execute')),
    setResourceValue: vi
      .spyOn(moduleRef.get(SetResourceValueHandler), 'execute')
      .mockImplementation(notStubbed('SetResourceValueHandler.execute'))
  };

  return {
    stubs,
    registry: createToolRegistry([moduleRef.get(RuntimeStateTools)], {
      turnContextAvailable: true
    }).bind(fakeSession)
  };
}

describe('runtime state tools', () => {
  it('registers its tools in declaration order', async () => {
    const { registry } = await setupFake();

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'get_runtime_state',
      'spend_resource',
      'restore_resource',
      'set_resource_value'
    ]);
  });

  it('returns live resources and effects for one character', async () => {
    const { registry } = await setupSeeded();

    const state = runtimeStateSchema.parse(
      await registry.execute('get_runtime_state', { subject: { kind: 'character', id: ' pc_1 ' } })
    );

    expect(state.subject).toEqual(pcSubject);
    expect(state.resources).toEqual([
      expect.objectContaining({ resourceId: 'stamina', subject: pcSubject })
    ]);
    expect(state.effects.every((effect) => effect.subject.id === 'pc_1')).toBe(true);
    expect(state.effects.map((effect) => effect.id).sort()).toEqual([
      'fx_hidden',
      'fx_public',
      'fx_recovery'
    ]);
  });

  it('omits exclusiveSlotKey for effects without an exclusive slot', async () => {
    const { registry } = await setupSeeded();

    const state = runtimeStateSchema.parse(
      await registry.execute('get_runtime_state', { subject: pcSubject })
    );
    const slotlessEffect = defined(state.effects.find((effect) => effect.id === 'fx_public'));

    expect('exclusiveSlotKey' in slotlessEffect).toBe(false);
  });

  it('spends, restores, and sets a resource with resource_state_changed events', async () => {
    const { registry, eventLog, sessionId } = await setupSeeded();

    await expect(
      registry.execute('restore_resource', {
        subject: pcSubject,
        resourceId: 'stamina',
        amount: 3,
        reasonCode: ' second_wind '
      })
    ).resolves.toMatchObject({
      subject: pcSubject,
      changeKind: 'restored',
      before: { currentValue: 2, maxValue: 6 },
      after: { currentValue: 5, maxValue: 6 },
      reasonCode: 'second_wind'
    });
    await expect(
      registry.execute('spend_resource', {
        subject: pcSubject,
        resourceId: ' stamina ',
        amount: 1,
        reasonCode: 'dash'
      })
    ).resolves.toMatchObject({ changeKind: 'spent', after: { currentValue: 4, maxValue: 6 } });
    await expect(
      registry.execute('set_resource_value', {
        subject: pcSubject,
        resourceId: 'stamina',
        value: 0,
        reasonCode: 'exhausted'
      })
    ).resolves.toMatchObject({ changeKind: 'set', after: { currentValue: 0, maxValue: 6 } });

    expect(eventLog.listRecent(sessionId, 3)).toEqual([
      expect.objectContaining({
        kind: 'resource_state_changed',
        visibility: 'public',
        payload: {
          subject: pcSubject,
          resourceId: 'stamina',
          changeKind: 'set',
          before: { currentValue: 4, maxValue: 6 },
          after: { currentValue: 0, maxValue: 6 },
          reasonCode: 'exhausted',
          source: 'runtime_tool'
        }
      }),
      expect.objectContaining({ payload: expect.objectContaining({ changeKind: 'spent' }) }),
      expect.objectContaining({ payload: expect.objectContaining({ changeKind: 'restored' }) })
    ]);
  });

  it('rejects characters outside the campaign scope', async () => {
    const { registry, eventLog, sessionId } = await setupSeeded();

    await expect(
      registry.execute('spend_resource', {
        subject: { kind: 'character', id: 'pc_2' },
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'dash'
      })
    ).rejects.toThrow('Character not found: pc_2');
    expect(eventLog.listRecent(sessionId)).toEqual([]);
  });

  it('rejects a whitespace-only reasonCode before calling the resource service', async () => {
    const { registry, stubs } = await setupFake();

    await expect(
      registry.execute('spend_resource', {
        subject: pcSubject,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: '   '
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool spend_resource: /);
    await expect(
      registry.execute('spend_resource', {
        subject: pcSubject,
        resourceId: 'stamina',
        amount: '1',
        reasonCode: 'dash'
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool spend_resource: /);
    expect(stubs.spendResource).not.toHaveBeenCalled();
  });

  it('refuses the character id alone and a subject of an unknown kind, before any handler runs', async () => {
    const { registry, stubs } = await setupFake();

    await expect(registry.execute('get_runtime_state', { characterId: 'pc_1' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool get_runtime_state: /
    );
    await expect(
      registry.execute('spend_resource', {
        subject: { kind: 'npc', id: 'pc_1' },
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'dash'
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool spend_resource: /);
    expect(stubs.getRuntimeState).not.toHaveBeenCalled();
    expect(stubs.spendResource).not.toHaveBeenCalled();
  });

  it('passes an encounter entity subject on to the query and the commands', async () => {
    const { registry, stubs } = await setupFake();
    const wolf = { kind: 'encounter_entity', id: 'wolf_1' } as const;
    const change = {
      subject: wolf,
      resourceId: 'stamina',
      changeKind: 'spent',
      before: { currentValue: 6, maxValue: 6 },
      after: { currentValue: 2, maxValue: 6 },
      reasonCode: 'bitten',
      visibility: 'public'
    } as const;

    stubs.getRuntimeState.mockResolvedValue({ subject: wolf, resources: [], effects: [] });
    stubs.spendResource.mockResolvedValue(change);

    await registry.execute('get_runtime_state', {
      subject: { kind: 'encounter_entity', id: ' wolf_1 ' }
    });
    await registry.execute('spend_resource', {
      subject: wolf,
      resourceId: 'stamina',
      amount: 4,
      reasonCode: 'bitten'
    });

    expect(stubs.getRuntimeState).toHaveBeenCalledWith(new GetRuntimeStateQuery(fakeSession, wolf));
    expect(stubs.spendResource).toHaveBeenCalledWith(
      new SpendResourceCommand(fakeSession, {
        subject: wolf,
        resourceId: 'stamina',
        amount: 4,
        reasonCode: 'bitten'
      })
    );
  });

  it('reads the state as a query and dispatches each change as a command, for the character', async () => {
    const { registry, stubs } = await setupFake();
    const change = {
      subject: pcSubject,
      resourceId: 'stamina',
      changeKind: 'spent',
      before: { currentValue: 2, maxValue: 6 },
      after: { currentValue: 1, maxValue: 6 },
      reasonCode: 'dash',
      visibility: 'public'
    } as const;

    stubs.getRuntimeState.mockResolvedValue({ subject: pcSubject, resources: [], effects: [] });
    stubs.spendResource.mockResolvedValue(change);
    stubs.restoreResource.mockResolvedValue({ ...change, changeKind: 'restored' });
    stubs.setResourceValue.mockResolvedValue({ ...change, changeKind: 'set' });

    await registry.execute('get_runtime_state', { subject: { kind: 'character', id: ' pc_1 ' } });
    await registry.execute('spend_resource', {
      subject: pcSubject,
      resourceId: ' stamina ',
      amount: 1,
      reasonCode: 'dash'
    });
    await registry.execute('restore_resource', {
      subject: pcSubject,
      resourceId: 'stamina',
      amount: 2,
      reasonCode: 'rest'
    });
    await registry.execute('set_resource_value', {
      subject: pcSubject,
      resourceId: 'stamina',
      value: 0,
      reasonCode: 'exhausted'
    });

    expect(stubs.getRuntimeState).toHaveBeenCalledWith(
      new GetRuntimeStateQuery(fakeSession, pcSubject)
    );
    expect(stubs.spendResource).toHaveBeenCalledWith(
      new SpendResourceCommand(fakeSession, {
        subject: pcSubject,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'dash'
      })
    );
    expect(stubs.restoreResource).toHaveBeenCalledWith(
      new RestoreResourceCommand(fakeSession, {
        subject: pcSubject,
        resourceId: 'stamina',
        amount: 2,
        reasonCode: 'rest'
      })
    );
    expect(stubs.setResourceValue).toHaveBeenCalledWith(
      new SetResourceValueCommand(fakeSession, {
        subject: pcSubject,
        resourceId: 'stamina',
        value: 0,
        reasonCode: 'exhausted'
      })
    );
  });
});
