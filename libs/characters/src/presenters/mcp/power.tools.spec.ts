import { describe, it, vi } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import type { PackScopedRef } from '@storywarden/shared/domain';
import { PowerTools, type PowerToolsDeps } from './power.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

/**
 * The power tools over seeded runtime state, with `overrides` replacing some of their deps. Every
 * owner is granted `options.grantedPowerRefs`.
 */
function setupSeeded(
  overrides: Partial<PowerToolsDeps> = {},
  options: { grantedPowerRefs?: PackScopedRef[] } = {}
) {
  const seed = seedRuntimeState(options);
  const tools = new PowerTools({
    session: () => seed.session,
    characterScope: seed.characterScope,
    transaction: seed.transaction,
    eventLog: seed.eventLog,
    ownedRuntimeCollections: seed.ownedRuntimeCollections,
    refreshCharacterProjection: () => null,
    reconciliationRecorder: seed.reconciliationRecorder,
    ...overrides
  });

  return { ...seed, registry: createToolRegistry([tools]) };
}

function fakeOwnedRuntimeCollections(): PowerToolsDeps['ownedRuntimeCollections'] {
  return {
    preparePower: notStubbed('ownedRuntimeCollections.preparePower'),
    unpreparePower: notStubbed('ownedRuntimeCollections.unpreparePower'),
    listPowerState: notStubbed('ownedRuntimeCollections.listPowerState')
  };
}

/** The power tools over fakes whose every method throws until `overrides` replaces it. */
function setupFake(overrides: Partial<PowerToolsDeps> = {}) {
  const tools = new PowerTools({
    session: () => fakeSession,
    characterScope: { require: notStubbed('characterScope.require') },
    transaction: new PassThroughTransactionRunner(),
    eventLog: createFakeEventLog(),
    ownedRuntimeCollections: fakeOwnedRuntimeCollections(),
    refreshCharacterProjection: notStubbed('refreshCharacterProjection'),
    reconciliationRecorder: { record: notStubbed('reconciliationRecorder.record') },
    ...overrides
  });

  return { registry: createToolRegistry([tools]) };
}

describe('power tools', () => {
  it('registers its tools in declaration order', () => {
    const { registry } = setupFake();

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'list_power_state',
      'prepare_power',
      'unprepare_power'
    ]);
  });

  it('prepares, lists, and unprepares powers with audit events and projection refreshes', async () => {
    const refreshCharacterProjection = vi.fn(() => null);
    const owner = { kind: 'character', id: 'pc_1' };
    const powerRef = { kind: 'spell', id: 'bless' };
    const { registry, eventLog, sessionId, session } = setupSeeded(
      { refreshCharacterProjection },
      { grantedPowerRefs: [powerRef] }
    );

    await expect(registry.execute('prepare_power', { owner, powerRef })).resolves.toMatchObject({
      owner,
      powerRef
    });
    await expect(registry.execute('list_power_state', { owner })).resolves.toEqual({
      granted: [expect.objectContaining({ owner, powerRef })],
      prepared: [expect.objectContaining({ owner, powerRef })]
    });
    await expect(
      registry.execute('unprepare_power', { owner, powerRef: { kind: ' spell ', id: ' bless ' } })
    ).resolves.toEqual({ ok: true });
    await expect(registry.execute('list_power_state', { owner })).resolves.toEqual({
      granted: [expect.objectContaining({ owner, powerRef })],
      prepared: []
    });

    expect(refreshCharacterProjection.mock.calls).toEqual([
      [session, { characterId: 'pc_1', reason: 'power_prepared' }],
      [session, { characterId: 'pc_1', reason: 'power_unprepared' }]
    ]);
    expect(eventLog.listRecent(sessionId, 2)).toEqual([
      expect.objectContaining({
        kind: 'power_unprepared',
        payload: { owner, powerRef },
        visibility: 'public'
      }),
      expect.objectContaining({
        kind: 'power_prepared',
        payload: { owner, powerRef },
        visibility: 'public'
      })
    ]);
  });

  it('rejects encounter-entity owners', async () => {
    const { registry } = setupSeeded();

    await expect(
      registry.execute('list_power_state', { owner: { kind: 'encounter_entity', id: 'wolf_1' } })
    ).rejects.toThrow('Owned runtime collections only support character owners');
  });

  it('rejects a whitespace-only power ref id before calling the collection service', async () => {
    const preparePower = vi.fn();
    // A plain fake: spreading the seeded service, a class instance, would drop its methods.
    const { registry } = setupFake({
      ownedRuntimeCollections: { ...fakeOwnedRuntimeCollections(), preparePower }
    });

    await expect(
      registry.execute('prepare_power', {
        owner: { kind: 'character', id: 'pc_1' },
        powerRef: { kind: 'spell', id: '  ' }
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool prepare_power: /);
    expect(preparePower).not.toHaveBeenCalled();
  });
});
