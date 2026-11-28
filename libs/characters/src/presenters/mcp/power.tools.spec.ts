import { describe, it, vi } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import type { PackScopedRef } from '@storywarden/shared/domain';
import { PowerTools } from './power.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

/** The power tools over seeded runtime state. Every owner is granted `options.grantedPowerRefs`. */
function setupSeeded(options: { grantedPowerRefs?: PackScopedRef[] } = {}) {
  const seed = seedRuntimeState(options);
  const tools = new PowerTools(
    seed.characterScope,
    seed.ownedRuntimeCollections,
    seed.characterService,
    seed.reconciliationRecorder,
    seed.eventLog,
    seed.transaction
  );

  return {
    ...seed,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(seed.session)
  };
}

/**
 * The power tools over real services whose every method a tool could reach throws until a test
 * replaces it; it returns those methods' spies.
 */
function setupFake() {
  const { characterScope, ownedRuntimeCollections, characterService, reconciliationRecorder } =
    seedRuntimeState();
  const stubs = {
    require: vi
      .spyOn(characterScope, 'require')
      .mockImplementation(notStubbed('characterScope.require')),
    preparePower: vi
      .spyOn(ownedRuntimeCollections, 'preparePower')
      .mockImplementation(notStubbed('ownedRuntimeCollections.preparePower')),
    unpreparePower: vi
      .spyOn(ownedRuntimeCollections, 'unpreparePower')
      .mockImplementation(notStubbed('ownedRuntimeCollections.unpreparePower')),
    listPowerState: vi
      .spyOn(ownedRuntimeCollections, 'listPowerState')
      .mockImplementation(notStubbed('ownedRuntimeCollections.listPowerState')),
    refreshCharacterProjection: vi
      .spyOn(characterService, 'refreshCharacterProjection')
      .mockImplementation(notStubbed('characterService.refreshCharacterProjection')),
    record: vi
      .spyOn(reconciliationRecorder, 'record')
      .mockImplementation(notStubbed('reconciliationRecorder.record'))
  };
  const tools = new PowerTools(
    characterScope,
    ownedRuntimeCollections,
    characterService,
    reconciliationRecorder,
    createFakeEventLog(),
    new PassThroughTransactionRunner()
  );

  return {
    stubs,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(fakeSession)
  };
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
    const owner = { kind: 'character', id: 'pc_1' };
    const powerRef = { kind: 'spell', id: 'bless' };
    const { registry, eventLog, sessionId, session, characterService } = setupSeeded({
      grantedPowerRefs: [powerRef]
    });
    // The real refresh: the seeded resources already match their definitions, so each
    // reconciliation it records changes nothing.
    const refreshCharacterProjection = vi.spyOn(characterService, 'refreshCharacterProjection');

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
  });

  it('rejects encounter-entity owners', async () => {
    const { registry } = setupSeeded();

    await expect(
      registry.execute('list_power_state', { owner: { kind: 'encounter_entity', id: 'wolf_1' } })
    ).rejects.toThrow('Owned runtime collections only support character owners');
  });

  it('rejects a whitespace-only power ref id before calling the collection service', async () => {
    const { registry, stubs } = setupFake();

    await expect(
      registry.execute('prepare_power', {
        owner: { kind: 'character', id: 'pc_1' },
        powerRef: { kind: 'spell', id: '  ' }
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool prepare_power: /);
    expect(stubs.preparePower).not.toHaveBeenCalled();
  });
});
