import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { DrizzleTurnRepository } from '@storywarden/audit/testing';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { EffectAppliedEvent } from '../../domain/events/effect-applied.event';
import { EffectEndedEvent } from '../../domain/events/effect-ended.event';
import { charactersSession } from '../../testing/characters-contexts';
import { charactersSystem } from '../../testing/characters-systems';
import {
  closeRuntimeState,
  openRuntimeStateSpec,
  type RuntimeStateSpec
} from '../../testing/runtime-state-fixture';
import { ApplyEffectCommand } from './apply-effect.command';
import { ApplyEffectHandler } from './apply-effect.handler';

afterEach(closeRuntimeState);

const pc1 = { kind: 'character', id: 'pc_1' } as const;

/** Two effects that share the `stance` slot, the second hidden from the players. */
function openSpec() {
  return openRuntimeStateSpec(
    charactersSystem({
      effects: {
        effects: [
          {
            id: 'silver_guard',
            visibility: 'public',
            exclusiveSlotKey: 'stance',
            exclusiveBehavior: 'supersede',
            duration: { kind: 'indefinite' }
          },
          {
            id: 'veil_guard',
            visibility: 'gm_hidden',
            exclusiveSlotKey: 'stance',
            exclusiveBehavior: 'supersede',
            duration: { kind: 'indefinite' }
          }
        ]
      }
    })
  );
}

/** The spec's session in a turn it started. */
function inTurn(spec: RuntimeStateSpec): SessionContext {
  const turn = new DrizzleTurnRepository(drizzleDatabaseOn(spec.db)).start({
    sessionId: spec.session.sessionId,
    policyVersionId: 1
  });

  return charactersSession(spec.campaign, spec.session.sessionId, {
    turnId: turn.id,
    policyVersionId: 1
  });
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

describe('ApplyEffectHandler', () => {
  it('logs the supersession and the application in the turn, then publishes their events', async () => {
    const spec = await openSpec();
    const session = inTurn(spec);
    const first = await spec.commandBus.execute(
      new ApplyEffectCommand(session, {
        subject: pc1,
        effectId: 'silver_guard',
        reasonCode: 'raise'
      })
    );

    spec.published.length = 0;

    const second = await spec.moduleRef
      .get(ApplyEffectHandler)
      .execute(
        new ApplyEffectCommand(session, {
          subject: pc1,
          effectId: 'veil_guard',
          reasonCode: 'veil'
        })
      );

    expect(spec.eventLog.listRecent(session.sessionId, 2)).toEqual([
      expect.objectContaining({
        kind: 'effect_state_changed',
        visibility: 'gm_hidden',
        turnId: session.turn?.turnId,
        payload: expect.objectContaining({
          effectStateId: second.effectStateId,
          changeKind: 'applied',
          supersededEffectStateId: first.effectStateId
        })
      }),
      expect.objectContaining({
        kind: 'effect_state_changed',
        visibility: 'gm_hidden',
        turnId: session.turn?.turnId,
        payload: expect.objectContaining({
          effectStateId: first.effectStateId,
          changeKind: 'superseded',
          replacedByEffectStateId: second.effectStateId
        })
      })
    ]);
    expect(spec.published).toEqual([expect.any(EffectEndedEvent), expect.any(EffectAppliedEvent)]);
    expect(spec.published[1]).toMatchObject({
      application: {
        effectStateId: second.effectStateId,
        supersededEffectStateId: first.effectStateId
      }
    });
  });

  it('reads the turn once, after the write; a refused application never reads it and logs and publishes nothing', async () => {
    const spec = await openSpec();
    const { session, reads } = countingTurnReads(spec);

    await spec.commandBus.execute(
      new ApplyEffectCommand(session, {
        subject: pc1,
        effectId: 'silver_guard',
        reasonCode: 'raise'
      })
    );

    expect(reads.count).toBe(1);

    spec.published.length = 0;
    reads.count = 0;

    await expect(
      spec.commandBus.execute(
        new ApplyEffectCommand(session, { subject: pc1, effectId: 'missing', reasonCode: 'raise' })
      )
    ).rejects.toThrow('Unknown effect definition: missing');
    await expect(
      spec.commandBus.execute(
        new ApplyEffectCommand(session, {
          subject: { kind: 'character', id: 'pc_9' },
          effectId: 'silver_guard',
          reasonCode: 'raise'
        })
      )
    ).rejects.toThrow('Character not found: pc_9');

    expect(reads.count).toBe(0);
    expect(spec.eventLog.listRecent(session.sessionId)).toHaveLength(1);
    expect(spec.published).toEqual([]);
  });
});
