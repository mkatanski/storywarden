import { afterEach, describe, it, vi } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { createToolRegistry } from '@storywarden/core/mcp';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';
import { ApplyRecoveryCommand } from '../../application/commands/apply-recovery.command';
import { ApplyRecoveryHandler } from '../../application/commands/apply-recovery.handler';
import { RecoveryTools } from './recovery.tools';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { closeCharacters, openCharacters } from '../../testing/characters-fixture';

afterEach(closeCharacters);

const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

const breatherContext = { elapsed: { unit: 'minute', amount: 10 }, interrupted: false };
const pcSubject = { kind: 'character', id: 'pc_1' } as const;

/** The recovery tool over seeded runtime state, through the real handler. */
async function setupSeeded() {
  const seed = seedRuntimeState();
  const { moduleRef } = await openCharacters(seed);

  return {
    ...seed,
    registry: createToolRegistry([moduleRef.get(RecoveryTools)], {
      turnContextAvailable: true
    }).bind(seed.session)
  };
}

/** The recovery tool over a handler whose `execute` throws until a test replaces it. */
async function setupFake() {
  const seed = seedRuntimeState();
  const { moduleRef } = await openCharacters({
    ...seed,
    eventLog: createFakeEventLog(),
    transaction: new PassThroughTransactionRunner()
  });
  const stubs = {
    applyRecovery: vi
      .spyOn(moduleRef.get(ApplyRecoveryHandler), 'execute')
      .mockImplementation(notStubbed('ApplyRecoveryHandler.execute'))
  };

  return {
    stubs,
    registry: createToolRegistry([moduleRef.get(RecoveryTools)], {
      turnContextAvailable: true
    }).bind(fakeSession)
  };
}

describe('recovery tools', () => {
  it('registers its tool', async () => {
    const { registry } = await setupFake();

    expect(registry.tools.map((tool) => tool.name)).toEqual(['apply_recovery']);
  });

  it('applies a recovery with resource, effect, and recovery_applied events', async () => {
    const { registry, eventLog, sessionId, resourceRepo, effectRepo } = await setupSeeded();

    await expect(
      registry.execute('apply_recovery', {
        subject: pcSubject,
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
    const { registry, effectRepo, resourceRepo, eventLog } = await setupSeeded();

    vi.spyOn(eventLog, 'append').mockImplementation(() => {
      appendCount += 1;

      if (appendCount === 2) {
        throw new Error('event log unavailable');
      }

      return appendCount;
    });

    await expect(
      registry.execute('apply_recovery', {
        subject: pcSubject,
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

  it('passes the subject on, an encounter entity too, and a numeric recovery id as a string', async () => {
    const { registry, stubs } = await setupFake();
    const { applyRecovery } = stubs;
    const wolf = { kind: 'encounter_entity', id: 'wolf_1' } as const;

    applyRecovery.mockResolvedValue({
      subject: wolf,
      recoveryId: '0',
      reasonCode: 'recover',
      resourceChanges: [],
      effectChanges: []
    });

    await registry.execute('apply_recovery', {
      subject: { kind: 'encounter_entity', id: ' wolf_1 ' },
      recoveryId: 0,
      context: breatherContext,
      reasonCode: 'recover'
    });

    expect(applyRecovery).toHaveBeenCalledWith(
      new ApplyRecoveryCommand(fakeSession, {
        subject: wolf,
        recoveryId: '0',
        context: breatherContext,
        reasonCode: 'recover'
      })
    );
  });

  it('rejects omitted ids and malformed contexts before dispatching them', async () => {
    const { registry, stubs } = await setupFake();

    for (const input of [
      { recoveryId: 'breather', context: breatherContext, reasonCode: 'recover' },
      { characterId: 'pc_1', recoveryId: 'breather', context: breatherContext, reasonCode: 'r' },
      { subject: pcSubject, context: breatherContext, reasonCode: 'recover' },
      { subject: pcSubject, recoveryId: 'breather', context: {}, reasonCode: 'recover' },
      { subject: pcSubject, recoveryId: 'breather', context: breatherContext, reasonCode: ' ' }
    ]) {
      await expect(registry.execute('apply_recovery', input)).rejects.toThrow(
        /^Input validation error: Invalid arguments for tool apply_recovery: /
      );
    }

    expect(stubs.applyRecovery).not.toHaveBeenCalled();
  });
});
