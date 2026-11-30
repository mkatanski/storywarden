import { afterEach, describe, it, vi } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import type { PackScopedRef } from '@storywarden/shared/domain';
import { PreparePowerCommand } from '../../application/commands/prepare-power.command';
import { PreparePowerHandler } from '../../application/commands/prepare-power.handler';
import { UnpreparePowerHandler } from '../../application/commands/unprepare-power.handler';
import { GetPowerStateHandler } from '../../application/queries/get-power-state.handler';
import { PowerPreparedEvent } from '../../domain/events/power-prepared.event';
import { PowerUnpreparedEvent } from '../../domain/events/power-unprepared.event';
import { closeCharacters, openCharacters } from '../../testing/characters-fixture';
import { PowerTools } from './power.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

afterEach(closeCharacters);

const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

/**
 * The power tools over seeded runtime state, through the real handlers. Every owner is granted
 * `options.grantedPowerRefs`.
 */
async function setupSeeded(options: { grantedPowerRefs?: PackScopedRef[] } = {}) {
  const seed = seedRuntimeState(options);
  const { moduleRef, published } = await openCharacters(seed);

  return {
    ...seed,
    published,
    registry: createToolRegistry([moduleRef.get(PowerTools)], {
      turnContextAvailable: true
    }).bind(seed.session)
  };
}

/** The power tools over handlers whose `execute` throws until a test replaces it. */
async function setupFake() {
  const seed = seedRuntimeState();
  const { moduleRef } = await openCharacters({
    ...seed,
    eventLog: createFakeEventLog(),
    transaction: new PassThroughTransactionRunner()
  });
  const stubs = {
    listPowerState: vi
      .spyOn(moduleRef.get(GetPowerStateHandler), 'execute')
      .mockImplementation(notStubbed('GetPowerStateHandler.execute')),
    preparePower: vi
      .spyOn(moduleRef.get(PreparePowerHandler), 'execute')
      .mockImplementation(notStubbed('PreparePowerHandler.execute')),
    unpreparePower: vi
      .spyOn(moduleRef.get(UnpreparePowerHandler), 'execute')
      .mockImplementation(notStubbed('UnpreparePowerHandler.execute'))
  };

  return {
    stubs,
    registry: createToolRegistry([moduleRef.get(PowerTools)], {
      turnContextAvailable: true
    }).bind(fakeSession)
  };
}

describe('power tools', () => {
  it('registers its tools in declaration order', async () => {
    const { registry } = await setupFake();

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'list_power_state',
      'prepare_power',
      'unprepare_power'
    ]);
  });

  it('prepares, lists, and unprepares powers with audit events and projection refreshes', async () => {
    const owner = { kind: 'character', id: 'pc_1' };
    const powerRef = { kind: 'spell', id: 'bless' };
    const { registry, eventLog, sessionId, session, characterProjections, published } =
      await setupSeeded({ grantedPowerRefs: [powerRef] });
    // The real refresh: the seeded resources already match their definitions, so each
    // reconciliation it records changes nothing.
    const refreshCharacterProjection = vi.spyOn(characterProjections, 'refresh');

    await expect(registry.execute('prepare_power', { owner, powerRef })).resolves.toMatchObject({
      owner,
      powerRef
    });
    await expect(registry.execute('list_power_state', { owner })).resolves.toEqual({
      granted: [expect.objectContaining({ owner, powerRef })],
      prepared: [expect.objectContaining({ owner, powerRef })],
      preparationRules: []
    });
    await expect(
      registry.execute('unprepare_power', { owner, powerRef: { kind: ' spell ', id: ' bless ' } })
    ).resolves.toEqual({ ok: true });
    await expect(registry.execute('list_power_state', { owner })).resolves.toEqual({
      granted: [expect.objectContaining({ owner, powerRef })],
      prepared: [],
      preparationRules: []
    });

    expect(refreshCharacterProjection.mock.calls).toEqual([
      [session, { characterId: 'pc_1', trigger: 'runtime_collection_mutated' }],
      [session, { characterId: 'pc_1', trigger: 'runtime_collection_mutated' }]
    ]);
    expect(eventLog.listRecent(sessionId, 4)).toEqual([
      expect.objectContaining({
        kind: 'character_state_reconciled',
        payload: expect.objectContaining({ characterId: 'pc_1', initializedResources: [] })
      }),
      expect.objectContaining({
        kind: 'power_unprepared',
        payload: { owner, powerRef },
        visibility: 'public'
      }),
      expect.objectContaining({ kind: 'character_state_reconciled' }),
      expect.objectContaining({
        kind: 'power_prepared',
        payload: { owner, powerRef },
        visibility: 'public'
      })
    ]);
    expect(published.filter((event) => event instanceof PowerPreparedEvent)).toEqual([
      new PowerPreparedEvent({ kind: 'character', id: 'pc_1' }, powerRef)
    ]);
    expect(published.filter((event) => event instanceof PowerUnpreparedEvent)).toEqual([
      new PowerUnpreparedEvent({ kind: 'character', id: 'pc_1' }, powerRef)
    ]);
  });

  it('dispatches the preparation with the trimmed input', async () => {
    const { registry, stubs } = await setupFake();
    const prepared = {
      owner: { kind: 'character' as const, id: 'pc_1' },
      powerRef: { kind: 'spell', id: 'bless' },
      preparedAt: '2026-04-22T10:00:00.000Z'
    };
    stubs.preparePower.mockResolvedValue(prepared);

    await expect(
      registry.execute('prepare_power', {
        owner: { kind: 'character', id: ' pc_1 ' },
        powerRef: { kind: 'spell', id: ' bless ' }
      })
    ).resolves.toEqual(prepared);
    expect(stubs.preparePower).toHaveBeenCalledWith(
      new PreparePowerCommand(fakeSession, {
        owner: { kind: 'character', id: 'pc_1' },
        powerRef: { kind: 'spell', id: 'bless' }
      })
    );
  });

  it('rejects encounter-entity owners', async () => {
    const { registry } = await setupSeeded();

    await expect(
      registry.execute('list_power_state', { owner: { kind: 'encounter_entity', id: 'wolf_1' } })
    ).rejects.toThrow('Owned runtime collections only support character owners');
  });

  it('rejects a whitespace-only power ref id before dispatching', async () => {
    const { registry, stubs } = await setupFake();

    await expect(
      registry.execute('prepare_power', {
        owner: { kind: 'character', id: 'pc_1' },
        powerRef: { kind: 'spell', id: '  ' }
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool prepare_power: /);
    expect(stubs.preparePower).not.toHaveBeenCalled();
  });
});
