import { describe, it, vi } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { fakeStoredCharacter } from '../../testing/fake-stored-character';
import type { EventLogRepository } from '@storywarden/audit';
import { RecoveryTools, type RecoveryToolsDeps } from './recovery.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

const breatherContext = { elapsed: { unit: 'minute', amount: 10 }, interrupted: false };
const pcSubject = { kind: 'character', id: 'pc_1' } as const;

/** The recovery tools over seeded runtime state, with `overrides` replacing some of their deps. */
function setupSeeded(overrides: Partial<RecoveryToolsDeps> = {}) {
  const seed = seedRuntimeState();
  const tools = new RecoveryTools({
    session: () => seed.session,
    characterScope: seed.characterScope,
    transaction: seed.transaction,
    eventLog: seed.eventLog,
    runtimeSubjectEffects: seed.effectRepo,
    recoveryService: seed.recoveryService,
    ...overrides
  });

  return { ...seed, registry: createToolRegistry([tools]) };
}

/** The recovery tools over fakes whose every method throws until `overrides` replaces it. */
function setupFake(overrides: Partial<RecoveryToolsDeps> = {}) {
  const tools = new RecoveryTools({
    session: () => fakeSession,
    characterScope: { require: notStubbed('characterScope.require') },
    transaction: new PassThroughTransactionRunner(),
    eventLog: createFakeEventLog(),
    runtimeSubjectEffects: { get: notStubbed('runtimeSubjectEffects.get') },
    recoveryService: { applyRecovery: notStubbed('recoveryService.applyRecovery') },
    ...overrides
  });

  return { registry: createToolRegistry([tools]) };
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
    const eventLog: Pick<EventLogRepository, 'append'> = {
      append() {
        appendCount += 1;

        if (appendCount === 2) {
          throw new Error('event log unavailable');
        }

        return appendCount;
      }
    };
    const { registry, effectRepo, resourceRepo } = setupSeeded({ eventLog });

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
    const applyRecovery = vi.fn(() => ({
      subject: { kind: 'character' as const, id: 'pc_1' },
      recoveryId: '0',
      reasonCode: 'recover',
      resourceChanges: [],
      effectChanges: []
    }));
    const { registry } = setupFake({
      characterScope: {
        require: (_campaign, id) =>
          fakeStoredCharacter({
            id,
            campaignId: 'campaign-1',
            systemModuleId: 'example-fantasy',
            systemModuleVersion: '0.2.0'
          })
      },
      recoveryService: { applyRecovery }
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
    const applyRecovery = vi.fn();
    const { registry } = setupFake({ recoveryService: { applyRecovery } });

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

    expect(applyRecovery).not.toHaveBeenCalled();
  });
});
