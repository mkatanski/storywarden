import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { EffectDefinition, RecoveryDefinition } from './character-state.types';
import { EffectAppliedEvent } from './events/effect-applied.event';
import { EffectDurationChangedEvent } from './events/effect-duration-changed.event';
import { EffectEndedEvent } from './events/effect-ended.event';
import { RecoveryAppliedEvent } from './events/recovery-applied.event';
import { ResourceStateChangedEvent } from './events/resource-state-changed.event';
import { RuntimeSubjectStateDiscardedEvent } from './events/runtime-subject-state-discarded.event';
import { RuntimeSubjectState } from './runtime-subject-state';
import { EffectDuration } from './value-objects/effect-duration';
import { ExpiryContext } from './value-objects/expiry-context';
import { ReasonCode } from './value-objects/reason-code';
import { ResourceAmount } from './value-objects/resource-amount';

const pc1 = { kind: 'character', id: 'pc_1' } as const;
const reason = ReasonCode.of('test');

const guard: EffectDefinition = {
  id: 'guard',
  visibility: 'public',
  exclusiveSlotKey: 'stance',
  exclusiveBehavior: 'supersede',
  duration: { kind: 'step_count', counter: 'round', amount: 2 }
};

/** `pc_1` with `stamina` 2/6, `focus` 3/3, and an active `guard` holding the `stance` slot. */
function state() {
  return RuntimeSubjectState.restore(
    pc1,
    [
      { resourceId: 'focus', currentValue: 3, maxValue: 3, visibility: 'owner_audit' },
      { resourceId: 'stamina', currentValue: 2, maxValue: 6, visibility: 'public' }
    ],
    [
      {
        id: 'fx_guard',
        effectId: 'guard',
        status: 'active',
        visibility: 'public',
        exclusiveSlotKey: 'stance',
        durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 2 })
      }
    ]
  );
}

describe('RuntimeSubjectState', () => {
  it('is named by its subject', () => {
    expect(state().id).toBe('character:pc_1');
    expect(state().subjectRef).toEqual(pc1);
  });

  it('records each resource change as an event, and reads its own changes', () => {
    const subject = state();

    const spent = subject.spendResource('stamina', ResourceAmount.of(2), reason);
    const restored = subject.restoreResource('stamina', ResourceAmount.of(1), reason);

    expect(spent).toEqual({
      subject: pc1,
      resourceId: 'stamina',
      changeKind: 'spent',
      before: { currentValue: 2, maxValue: 6 },
      after: { currentValue: 0, maxValue: 6 },
      reasonCode: 'test',
      visibility: 'public'
    });
    expect(restored.before).toEqual({ currentValue: 0, maxValue: 6 });
    expect(subject.getUncommittedEvents()).toEqual([
      new ResourceStateChangedEvent(spent),
      new ResourceStateChangedEvent(restored)
    ]);
  });

  it('refuses a resource the subject holds no state for', () => {
    expect(() => state().setResourceValue('resolve', 1, reason)).toThrow(
      'Missing runtime resource row for subject character:pc_1 and resource resolve'
    );
  });

  it('supersedes the effect in an exclusive slot before applying the new one', () => {
    const subject = state();

    const { result, applied, superseded } = subject.applyEffect({
      effectStateId: 'fx_new',
      definition: guard,
      reasonCode: reason,
      state: { stacks: 1 }
    });

    expect(result).toEqual({
      effectStateId: 'fx_new',
      effectId: 'guard',
      subject: pc1,
      changeKind: 'applied',
      status: 'active',
      reasonCode: 'test',
      visibility: 'public',
      supersededEffectStateId: 'fx_guard'
    });
    expect(applied.exclusiveSlotKey).toBe('stance');
    expect(superseded?.status).toBe('superseded');
    expect(subject.activeEffects().map((effect) => effect.id)).toEqual(['fx_new']);

    const [ending, application] = subject.getUncommittedEvents();

    expect(ending).toBeInstanceOf(EffectEndedEvent);
    expect(ending).toMatchObject({ ending: { effectStateId: 'fx_guard', status: 'superseded' } });
    expect(application).toBeInstanceOf(EffectAppliedEvent);
    expect(application).toMatchObject({
      application: {
        effectStateId: 'fx_new',
        duration: { kind: 'step_count', counter: 'round', remaining: 2 },
        state: { stacks: 1 },
        supersededEffectStateId: 'fx_guard'
      }
    });
  });

  it('refuses an effect whose definition rejects an occupied slot, and records nothing', () => {
    const subject = state();

    expect(() =>
      subject.applyEffect({
        effectStateId: 'fx_new',
        definition: { ...guard, exclusiveBehavior: 'reject' },
        reasonCode: reason,
        state: undefined
      })
    ).toThrow('Exclusive slot already occupied: stance');
    expect(subject.getUncommittedEvents()).toEqual([]);
  });

  it('removes only an active effect', () => {
    const subject = state();

    expect(subject.removeEffect('fx_guard', reason)).toMatchObject({ changeKind: 'removed' });
    expect(() => subject.removeEffect('fx_guard', reason)).toThrow(
      'Active effect not found: fx_guard'
    );
    expect(subject.effect('fx_guard')?.status).toBe('removed');
  });

  it('evaluates expiry without recording anything, then counts down and expires as asked', () => {
    const subject = state();
    const oneRound = ExpiryContext.parse({ kind: 'step_advanced', counter: 'round', amount: 1 });

    expect(subject.evaluateExpiry(oneRound)).toEqual({
      expiringEffectIds: [],
      durationUpdates: [
        {
          effectStateId: 'fx_guard',
          duration: { kind: 'step_count', counter: 'round', remaining: 1 }
        }
      ]
    });
    expect(subject.getUncommittedEvents()).toEqual([]);

    const oneLeft = EffectDuration.parse({ kind: 'step_count', counter: 'round', remaining: 1 });

    subject.countDownEffect('fx_guard', guard, oneLeft, reason);
    expect(() => {
      subject.countDownEffect('fx_guard', guard, oneLeft, reason);
    }).toThrow('Invalid duration update for effect state fx_guard');
    expect(subject.evaluateExpiry(oneRound).expiringEffectIds).toEqual(['fx_guard']);

    subject.expireEffect('fx_guard', '2026-04-19T10:00:00.000Z', reason);

    expect(subject.getUncommittedEvents()).toEqual([
      new EffectDurationChangedEvent(
        pc1,
        'fx_guard',
        { kind: 'step_count', counter: 'round', remaining: 1 },
        'test'
      ),
      new EffectEndedEvent({
        subject: pc1,
        effectStateId: 'fx_guard',
        effectId: 'guard',
        status: 'expired',
        endedAt: '2026-04-19T10:00:00.000Z',
        reasonCode: 'test'
      })
    ]);
  });

  it('applies a recovery: resources in order, a restore that adds nothing unrecorded, then the effects', () => {
    const subject = state();
    const recovery: RecoveryDefinition = {
      id: 'breather',
      requirements: {
        minimumElapsed: { unit: 'minute', amount: 10 },
        interruptionsInvalidate: false
      },
      resourceChanges: [
        { resourceId: 'focus', mode: 'restore_to_max' },
        { resourceId: 'stamina', mode: 'restore_by_amount', amount: 2 }
      ],
      effectChanges: [{ effectId: 'guard', mode: 'remove_active' }]
    };

    const result = subject.applyRecovery(recovery, reason);

    expect(result.resourceChanges.map((change) => [change.resourceId, change.after])).toEqual([
      ['focus', { currentValue: 3, maxValue: 3 }],
      ['stamina', { currentValue: 4, maxValue: 6 }]
    ]);
    expect(result.effectChanges.map((change) => change.effectStateId)).toEqual(['fx_guard']);
    expect(subject.getUncommittedEvents().map((event) => event.constructor)).toEqual([
      ResourceStateChangedEvent,
      EffectEndedEvent,
      RecoveryAppliedEvent
    ]);
  });

  it('discards every resource and effect of a subject that leaves play', () => {
    const subject = state();

    subject.discard();

    expect(subject.activeEffects()).toEqual([]);
    expect(() => subject.resource('stamina')).toThrow(
      'Missing runtime resource row for subject character:pc_1 and resource stamina'
    );
    expect(subject.getUncommittedEvents()).toEqual([new RuntimeSubjectStateDiscardedEvent(pc1)]);
  });
});
