import { describe, it, vi } from 'vitest';
import { expect } from '../support/expect.js';
import type { EventLog } from '#domains/audit/index.js';
import type { ToolContext } from '#tools/context.js';
import { RecoveryTools } from '#tools/recovery.js';
import { createToolRegistry } from '#tools/registry.js';
import { createFakeToolContext, fakeStoredCharacter } from './support/fake-tool-context.js';
import { seedToolContext } from './support/seed-tool-context.js';

const breatherContext = { elapsed: { unit: 'minute', amount: 10 }, interrupted: false };
const pcSubject = { kind: 'character', id: 'pc_1' } as const;

/** The recovery tools over the services of a seeded or fake tool context. */
function buildRecoveryTools(ctx: ToolContext): RecoveryTools {
  return new RecoveryTools({
    campaignId: ctx.campaignId,
    systemModuleId: ctx.systemModuleId,
    systemModuleVersion: ctx.systemModuleVersion,
    characters: ctx.characters,
    sessionId: ctx.sessionId,
    transaction: ctx.transaction,
    eventLog: ctx.eventLog,
    getEventMetadata: ctx.getEventMetadata,
    runtimeSubjectEffects: ctx.effectRepo,
    recoveryService: ctx.recoveryService
  });
}

describe('recovery tools', () => {
  it('registers its tool', () => {
    const registry = createToolRegistry([buildRecoveryTools(createFakeToolContext())]);

    expect(registry.tools.map((tool) => tool.name)).toEqual(['apply_recovery']);
  });

  it('applies a recovery with resource, effect, and recovery_applied events', async () => {
    const { ctx, eventLog, sessionId, resourceRepo, effectRepo } = seedToolContext();
    const registry = createToolRegistry([buildRecoveryTools(ctx)]);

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
    const eventLog: Pick<EventLog, 'append'> = {
      append() {
        appendCount += 1;

        if (appendCount === 2) {
          throw new Error('event log unavailable');
        }

        return appendCount;
      }
    };
    const { ctx, effectRepo, resourceRepo } = seedToolContext({ eventLog });
    const registry = createToolRegistry([buildRecoveryTools(ctx)]);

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
    const registry = createToolRegistry([
      buildRecoveryTools(
        createFakeToolContext({
          characters: {
            get: (id) =>
              fakeStoredCharacter({
                id,
                campaignId: 'campaign-1',
                systemModuleId: 'example-fantasy',
                systemModuleVersion: '0.2.0'
              })
          },
          recoveryService: { applyRecovery }
        })
      )
    ]);

    await registry.execute('apply_recovery', {
      characterId: 'pc_1',
      recoveryId: 0,
      context: breatherContext,
      reasonCode: 'recover'
    });

    expect(applyRecovery).toHaveBeenCalledWith({
      subject: { kind: 'character', id: 'pc_1' },
      recoveryId: '0',
      context: breatherContext,
      reasonCode: 'recover'
    });
  });

  it('rejects omitted ids and malformed contexts before calling the recovery service', async () => {
    const applyRecovery = vi.fn();
    const registry = createToolRegistry([
      buildRecoveryTools(createFakeToolContext({ recoveryService: { applyRecovery } }))
    ]);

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
