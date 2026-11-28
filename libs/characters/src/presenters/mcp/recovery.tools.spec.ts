import { describe, it, vi } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { fakeStoredCharacter } from '../../testing/fake-stored-character';
import { RecoveryTools } from './recovery.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

const breatherContext = { elapsed: { unit: 'minute', amount: 10 }, interrupted: false };
const pcSubject = { kind: 'character', id: 'pc_1' } as const;

/** The recovery tools over seeded runtime state. */
function setupSeeded() {
  const seed = seedRuntimeState();
  const tools = new RecoveryTools(
    seed.characterScope,
    seed.effectRepo,
    seed.recoveryService,
    seed.eventLog,
    seed.transaction
  );

  return {
    ...seed,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(seed.session)
  };
}

/**
 * The recovery tools over real services whose every method a tool could reach throws until a test
 * replaces it; it returns those methods' spies.
 */
function setupFake() {
  const { characterScope, effectRepo, recoveryService } = seedRuntimeState();
  const stubs = {
    require: vi
      .spyOn(characterScope, 'require')
      .mockImplementation(notStubbed('characterScope.require')),
    getEffect: vi
      .spyOn(effectRepo, 'get')
      .mockImplementation(notStubbed('runtimeSubjectEffects.get')),
    applyRecovery: vi
      .spyOn(recoveryService, 'applyRecovery')
      .mockImplementation(notStubbed('recoveryService.applyRecovery'))
  };
  const tools = new RecoveryTools(
    characterScope,
    effectRepo,
    recoveryService,
    createFakeEventLog(),
    new PassThroughTransactionRunner()
  );

  return {
    stubs,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(fakeSession)
  };
}

describe('recovery tools', () => {
  it('registers its tool', () => {
    const { registry } = setupFake();

    expect(registry.tools.map((tool) => tool.name)).toEqual(['apply_recovery']);
  });

  it('applies a recovery with resource, effect, and recovery_applied events', async () => {
    const { registry, eventLog, sessionId, resourceRepo, effectRepo } = setupSeeded();

    await expect(
      registry.execute('apply_recovery', {
        characterId: 'pc_1',
        recoveryId: ' breather ',
        context: breatherContext,
        reasonCode: 'recover'
      })
    ).resolves.toMatchObject({
      subject: pcSubject,
      recoveryId: 'breather',
      reasonCode: 'recover',
      resourceChanges: [
        expect.objectContaining({ subject: pcSubject, after: { currentValue: 4, maxValue: 6 } })
      ],
      effectChanges: [expect.objectContaining({ subject: pcSubject, effectStateId: 'fx_recovery' })]
    });

    expect(resourceRepo.get({ kind: 'character', id: 'pc_1' }, 'stamina')).toMatchObject({
      currentValue: 4
    });
    expect(effectRepo.get('fx_recovery')).toMatchObject({ status: 'removed' });
    expect(
      eventLog.listRecent(sessionId, 3).map((event) => [event.kind, event.visibility])
    ).toEqual([
      ['recovery_applied', 'gm_hidden'],
      ['effect_state_changed', 'gm_hidden'],
      ['resource_state_changed', 'public']
    ]);
    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          subject: pcSubject,
          recoveryId: 'breather',
          context: breatherContext
        })
      })
    ]);
    expect(eventLog.listRecent(sessionId, 1)[0]?.payload).not.toHaveProperty('characterId');
  });

  it('rolls back recovery mutations when a later event-log append fails', async () => {
    let appendCount = 0;
    const { registry, effectRepo, resourceRepo, eventLog } = setupSeeded();

    vi.spyOn(eventLog, 'append').mockImplementation(() => {
      appendCount += 1;

      if (appendCount === 2) {
        throw new Error('event log unavailable');
      }

      return appendCount;
    });

    await expect(
      registry.execute('apply_recovery', {
        characterId: 'pc_1',
        recoveryId: 'breather',
        context: breatherContext,
        reasonCode: 'recover'
      })
    ).rejects.toThrow(/event log unavailable/);

    expect(resourceRepo.get({ kind: 'character', id: 'pc_1' }, 'stamina')).toMatchObject({
      currentValue: 2,
      maxValue: 6
    });
    expect(effectRepo.get('fx_recovery')).toMatchObject({ status: 'active', endedAt: null });
  });

  it('passes a numeric recovery id as a string', async () => {
    const { registry, stubs } = setupFake();
    const { applyRecovery } = stubs;

    stubs.require.mockImplementation((_campaign, id) =>
      fakeStoredCharacter({
        id,
        campaignId: 'campaign-1',
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0'
      })
    );
    applyRecovery.mockReturnValue({
      subject: { kind: 'character', id: 'pc_1' },
      recoveryId: '0',
      reasonCode: 'recover',
      resourceChanges: [],
      effectChanges: []
    });

    await registry.execute('apply_recovery', {
      characterId: 'pc_1',
      recoveryId: 0,
      context: breatherContext,
      reasonCode: 'recover'
    });

    expect(applyRecovery).toHaveBeenCalledWith(fakeSession, {
      subject: { kind: 'character', id: 'pc_1' },
      recoveryId: '0',
      context: breatherContext,
      reasonCode: 'recover'
    });
  });

  it('rejects omitted ids and malformed contexts before calling the recovery service', async () => {
    const { registry, stubs } = setupFake();

    for (const input of [
      { recoveryId: 'breather', context: breatherContext, reasonCode: 'recover' },
      { characterId: 'pc_1', context: breatherContext, reasonCode: 'recover' },
      { characterId: 'pc_1', recoveryId: 'breather', context: {}, reasonCode: 'recover' },
      { characterId: 'pc_1', recoveryId: 'breather', context: breatherContext, reasonCode: ' ' }
    ]) {
      await expect(registry.execute('apply_recovery', input)).rejects.toThrow(
        /^Input validation error: Invalid arguments for tool apply_recovery: /
      );
    }

    expect(stubs.applyRecovery).not.toHaveBeenCalled();
  });
});
