import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { charactersSystem } from '../../testing/characters-systems';
import { closeCharacters, openCharactersSpec } from '../../testing/characters-fixture';

afterEach(closeCharacters);

const context = { kind: 'step_advanced', counter: 'round', amount: 1 } as const;
const pc1: RuntimeSubjectRef = { kind: 'character', id: 'pc_1' };
const wolf: RuntimeSubjectRef = { kind: 'encounter_entity', id: 'wolf_1' };

/**
 * The expiry over `pc_1`, in scope, and the encounter entity `wolf_1`, each with a `guard` that
 * runs two more rounds and a `haste` that runs one more.
 */
async function expiryOver() {
  const spec = await openCharactersSpec(
    charactersSystem({
      effects: {
        effects: [
          {
            id: 'guard',
            visibility: 'public',
            exclusiveBehavior: 'reject',
            duration: { kind: 'step_count', counter: 'round', amount: 2 }
          },
          {
            id: 'haste',
            visibility: 'gm_hidden',
            exclusiveBehavior: 'reject',
            duration: { kind: 'step_count', counter: 'round', amount: 1 }
          }
        ]
      }
    })
  );
  const effects = spec.providers.runtimeSubjectEffects;

  for (const [index, subject] of [pc1, wolf].entries()) {
    for (const [effectId, remaining] of [
      ['guard', 2],
      ['haste', 1]
    ] as const) {
      effects.create({
        id: `${subject.id}_${effectId}`,
        subject,
        effectId,
        status: 'active',
        visibility: effectId === 'guard' ? 'public' : 'gm_hidden',
        durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining }),
        stateJson: JSON.stringify({}),
        appliedAt: `2026-04-19T10:0${String(index)}:00.000Z`
      });
    }
  }

  return { ...spec, expiry: spec.providers.characterEffectExpiry, effects };
}

describe('CharacterEffectExpiry', () => {
  it("evaluates a character's effects against what passed", async () => {
    const { expiry } = await expiryOver();

    expect(expiry.evaluateEffectExpiry({ subject: pc1, context })).toEqual({
      expiringEffectIds: ['pc_1_haste'],
      durationUpdates: [
        {
          effectStateId: 'pc_1_guard',
          duration: { kind: 'step_count', counter: 'round', remaining: 1 }
        }
      ]
    });
  });

  it("evaluates an encounter entity's effects as it does a character's", async () => {
    const { expiry } = await expiryOver();

    expect(expiry.evaluateEffectExpiry({ subject: wolf, context })).toEqual({
      expiringEffectIds: ['wolf_1_haste'],
      durationUpdates: [
        {
          effectStateId: 'wolf_1_guard',
          duration: { kind: 'step_count', counter: 'round', remaining: 1 }
        }
      ]
    });
  });

  it("expires effects and counts others down, publishing nothing in the caller's transaction", async () => {
    const { expiry, effects, campaign, published } = await expiryOver();

    expect(
      expiry.expireEffects(campaign, {
        effectStateIds: ['pc_1_haste'],
        durationUpdates: [
          {
            effectStateId: 'pc_1_guard',
            duration: { kind: 'step_count', counter: 'round', remaining: 1 }
          }
        ],
        reasonCode: 'cadence_progressed'
      })
    ).toEqual({
      expiredEffectIds: ['pc_1_haste'],
      durationUpdates: [
        {
          effectStateId: 'pc_1_guard',
          duration: { kind: 'step_count', counter: 'round', remaining: 1 }
        }
      ],
      reasonCode: 'cadence_progressed'
    });
    expect(effects.get('pc_1_haste')).toMatchObject({ status: 'expired' });
    expect(effects.get('pc_1_guard')).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 1 })
    });
    expect(published).toEqual([]);
  });

  it('expires the effects of several subjects, and hands back each saved state once', async () => {
    const { expiry, effects, campaign } = await expiryOver();

    const { result, states } = expiry.expire(campaign, {
      effectStateIds: ['pc_1_haste', 'wolf_1_haste', 'pc_1_guard'],
      durationUpdates: [
        {
          effectStateId: 'wolf_1_guard',
          duration: { kind: 'step_count', counter: 'round', remaining: 1 }
        }
      ],
      reasonCode: 'round_ended'
    });

    expect(result.expiredEffectIds).toEqual(['pc_1_haste', 'wolf_1_haste', 'pc_1_guard']);
    expect(states.map((state) => state.subjectRef)).toEqual([pc1, wolf]);
    expect(
      ['pc_1_haste', 'wolf_1_haste', 'pc_1_guard', 'wolf_1_guard'].map(
        (effectStateId) => effects.get(effectStateId)?.status
      )
    ).toEqual(['expired', 'expired', 'expired', 'active']);
  });
});
