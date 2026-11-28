import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { EffectEndedEvent } from '../../domain/events/effect-ended.event';
import { RecoveryAppliedEvent } from '../../domain/events/recovery-applied.event';
import { ResourceStateChangedEvent } from '../../domain/events/resource-state-changed.event';
import { charactersSystem } from '../../testing/characters-systems';
import {
  closeRuntimeState,
  openRuntimeStateSpec,
  type RuntimeStateSpec
} from '../../testing/runtime-state-fixture';
import { ApplyRecoveryCommand } from './apply-recovery.command';
import { ApplyRecoveryHandler } from './apply-recovery.handler';

afterEach(closeRuntimeState);

const pc1 = { kind: 'character', id: 'pc_1' } as const;
const tenMinutes = { elapsed: { unit: 'minute', amount: 10 }, interrupted: false };

/** `pc_1` with `stamina` 2/6 and an active `winded`, which the `breather` restores and removes. */
async function openSpec() {
  const spec = await openRuntimeStateSpec(
    charactersSystem({
      resources: {
        resources: [
          {
            id: 'stamina',
            visibility: 'public',
            initialValue: { kind: 'fixed', value: 6 },
            maxValue: { kind: 'fixed', value: 6 }
          }
        ],
        recoveries: [
          {
            id: 'breather',
            requirements: {
              minimumElapsed: { unit: 'minute', amount: 10 },
              interruptionsInvalidate: true
            },
            resourceChanges: [{ resourceId: 'stamina', mode: 'restore_to_max' }],
            effectChanges: [{ effectId: 'winded', mode: 'remove_active' }]
          }
        ]
      },
      effects: {
        effects: [
          {
            id: 'winded',
            visibility: 'gm_hidden',
            exclusiveSlotKey: 'breath',
            exclusiveBehavior: 'reject',
            duration: { kind: 'indefinite' }
          }
        ]
      }
    })
  );

  spec.providers.runtimeSubjectResources.upsert({
    subject: pc1,
    resourceId: 'stamina',
    currentValue: 2,
    maxValue: 6,
    visibility: 'public'
  });
  spec.providers.runtimeSubjectEffects.create({
    id: 'fx_winded',
    subject: pc1,
    effectId: 'winded',
    status: 'active',
    visibility: 'gm_hidden',
    exclusiveSlotKey: 'breath',
    durationJson: JSON.stringify({ kind: 'indefinite' }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:00:00.000Z'
  });

  return spec;
}

/** The spec's session, counting how often its turn is read. */
function countingTurnReads(spec: RuntimeStateSpec) {
  const reads = { count: 0 };
  const session: SessionContext = {
    ...spec.session,
    get turn() {
      reads.count += 1;
      return undefined;
    }
  };

  return { session, reads };
}

describe('ApplyRecoveryHandler', () => {
  it('logs each change and then the recovery, reading the turn once, and publishes the events', async () => {
    const spec = await openSpec();
    const { session, reads } = countingTurnReads(spec);

    await spec.moduleRef.get(ApplyRecoveryHandler).execute(
      new ApplyRecoveryCommand(session, {
        subject: pc1,
        recoveryId: 'breather',
        context: tenMinutes,
        reasonCode: 'rest'
      })
    );

    expect(spec.eventLog.listRecent(session.sessionId)).toEqual([
      expect.objectContaining({ kind: 'recovery_applied', visibility: 'gm_hidden' }),
      expect.objectContaining({
        kind: 'effect_state_changed',
        visibility: 'gm_hidden',
        payload: expect.objectContaining({ effectStateId: 'fx_winded', exclusiveSlotKey: 'breath' })
      }),
      expect.objectContaining({ kind: 'resource_state_changed', visibility: 'public' })
    ]);
    expect(reads.count).toBe(1);
    expect(spec.published.map((event) => event.constructor)).toEqual([
      ResourceStateChangedEvent,
      EffectEndedEvent,
      RecoveryAppliedEvent
    ]);
  });

  it('refuses a recovery whose context does not meet its requirements, without reading the turn, logging or publishing', async () => {
    const spec = await openSpec();
    const { session, reads } = countingTurnReads(spec);

    await expect(
      spec.commandBus.execute(
        new ApplyRecoveryCommand(session, {
          subject: pc1,
          recoveryId: 'breather',
          context: { ...tenMinutes, interrupted: true },
          reasonCode: 'rest'
        })
      )
    ).rejects.toThrow('Recovery interrupted: breather');

    expect(reads.count).toBe(0);
    expect(spec.eventLog.listRecent(session.sessionId)).toEqual([]);
    expect(spec.published).toEqual([]);
  });
});
