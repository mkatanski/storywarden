import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { EffectDefinition } from '../../domain/character-state.types';
import type {
  ApplyEffectInput,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  RemoveEffectInput
} from '../../domain/runtime-subject-state.types';
import { charactersSystem } from '../../testing/characters-systems';
import { closeCharacters, openCharactersSpec } from '../../testing/characters-fixture';
import { seedEncounterEntity } from '../../testing/seed-encounter-entity';
import { EvaluateEffectExpiryQuery } from '../queries/evaluate-effect-expiry.query';
import { ApplyEffectCommand } from './apply-effect.command';
import { RemoveEffectCommand } from './remove-effect.command';

// The behaviour specs of the effect commands and the expiry query, through the buses, and of the
// expiry the expire command runs (`CharacterEffectExpiry.expireEffects`), against the effect
// definitions of the campaign's pinned module.

afterEach(closeCharacters);

const characterSubject: RuntimeSubjectRef = {
  kind: 'character',
  id: 'pc_1'
};

const effects: EffectDefinition[] = [
  {
    id: 'watchful_focus',
    visibility: 'public',
    exclusiveSlotKey: 'focus',
    exclusiveBehavior: 'supersede',
    duration: {
      kind: 'step_count',
      counter: 'round',
      amount: 10
    }
  },
  {
    id: 'warded_focus',
    visibility: 'owner_audit',
    exclusiveSlotKey: 'focus',
    exclusiveBehavior: 'reject',
    duration: {
      kind: 'elapsed_time',
      unit: 'minute',
      amount: 2
    }
  },
  {
    id: 'brief_haste',
    visibility: 'public',
    exclusiveBehavior: 'reject',
    duration: {
      kind: 'elapsed_time',
      unit: 'minute',
      amount: 2
    }
  },
  {
    id: 'lingering_silence',
    visibility: 'gm_hidden',
    exclusiveBehavior: 'reject',
    duration: {
      kind: 'until_recovery',
      recoveryId: 'short_rest'
    }
  },
  {
    id: 'enduring_aura',
    visibility: 'public',
    exclusiveBehavior: 'reject',
    duration: {
      kind: 'indefinite'
    }
  }
];

/** The effect commands and the expiry over `pc_1`, in scope without effects. */
async function seedService() {
  const spec = await openCharactersSpec(charactersSystem({ effects: { effects } }));
  const { commandBus, queryBus, session, campaign, providers } = spec;
  const service = {
    applyEffect: (input: ApplyEffectInput) =>
      commandBus.execute(new ApplyEffectCommand(session, input)),
    removeEffect: (input: RemoveEffectInput) =>
      commandBus.execute(new RemoveEffectCommand(session, input)),
    evaluateEffectExpiry: (input: EvaluateEffectExpiryInput) =>
      queryBus.execute(new EvaluateEffectExpiryQuery(session, input)),
    expireEffects: (input: ExpireEffectsInput) =>
      providers.characterEffectExpiry.expireEffects(campaign, input)
  };

  return { spec, service, effectRepo: providers.runtimeSubjectEffects };
}

describe('effect commands and expiry', () => {
  it('applies an effect and stores runtime duration state', async () => {
    const { service, effectRepo } = await seedService();

    const result = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: '  ability_used  ',
      state: { stacks: 2 }
    });

    expect(result).toMatchObject({
      effectId: 'watchful_focus',
      subject: characterSubject,
      changeKind: 'applied',
      status: 'active',
      reasonCode: 'ability_used',
      visibility: 'public'
    });
    expect(result.supersededEffectStateId).toBeUndefined();

    const row = effectRepo.get(result.effectStateId);
    expect(row).toMatchObject({
      id: result.effectStateId,
      subject: characterSubject,
      effectId: 'watchful_focus',
      status: 'active',
      visibility: 'public',
      exclusiveSlotKey: 'focus',
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'round',
        remaining: 10
      }),
      stateJson: JSON.stringify({ stacks: 2 })
    });
  });

  it('supersedes an active effect in a shared exclusive slot when configured', async () => {
    const { service, effectRepo } = await seedService();

    const first = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'first_apply'
    });

    const second = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'second_apply'
    });

    expect(second.supersededEffectStateId).toBe(first.effectStateId);
    expect(effectRepo.get(first.effectStateId)).toMatchObject({
      status: 'superseded',
      endedAt: expect.any(String)
    });
    expect(effectRepo.get(second.effectStateId)).toMatchObject({
      status: 'active'
    });
  });

  it('rejects an exclusive slot conflict when configured to reject', async () => {
    const { service } = await seedService();

    await service.applyEffect({
      subject: characterSubject,
      effectId: 'warded_focus',
      reasonCode: 'first_apply'
    });

    await expect(
      service.applyEffect({
        subject: characterSubject,
        effectId: 'warded_focus',
        reasonCode: 'second_apply'
      })
    ).rejects.toThrow(/Exclusive slot already occupied/);
  });

  it('applies effects to encounter entities through the shared subject seam', async () => {
    const { spec, service } = await seedService();
    const subject: RuntimeSubjectRef = {
      kind: 'encounter_entity',
      id: 'wolf_1'
    };

    seedEncounterEntity(spec.db, spec.providers.encounterEntities, {
      sessionId: spec.session.sessionId,
      id: subject.id
    });

    const result = await service.applyEffect({
      subject,
      effectId: 'brief_haste',
      reasonCode: 'trap_triggered'
    });

    expect(result.subject).toEqual(subject);
  });

  it("refuses an encounter entity of another session's encounter, and an unknown one", async () => {
    const { spec, service, effectRepo } = await seedService();
    const earlierSessionId = 'session-earlier';

    spec.db
      .prepare("INSERT INTO sessions (id, campaign_id, title, status) VALUES (?, ?, ?, 'closed')")
      .run(earlierSessionId, spec.campaign.campaignId, 'Earlier');
    seedEncounterEntity(spec.db, spec.providers.encounterEntities, {
      sessionId: earlierSessionId,
      id: 'wolf_earlier'
    });

    for (const id of ['wolf_earlier', 'wolf_unknown']) {
      await expect(
        service.applyEffect({
          subject: { kind: 'encounter_entity', id },
          effectId: 'brief_haste',
          reasonCode: 'trap_triggered'
        })
      ).rejects.toThrow(`Encounter entity not found: ${id}`);
      expect(effectRepo.listBySubject({ kind: 'encounter_entity', id })).toEqual([]);
    }
  });

  it('evaluates effect expiry from explicit progression contexts', async () => {
    const { service, effectRepo } = await seedService();

    const timeLimited = await service.applyEffect({
      subject: characterSubject,
      effectId: 'brief_haste',
      reasonCode: 'apply_time'
    });
    const stepLimited = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_step'
    });
    const recoveryLimited = await service.applyEffect({
      subject: characterSubject,
      effectId: 'lingering_silence',
      reasonCode: 'apply_recovery'
    });
    const indefinite = await service.applyEffect({
      subject: characterSubject,
      effectId: 'enduring_aura',
      reasonCode: 'apply_indefinite'
    });

    await expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'elapsed_time',
          unit: 'minute',
          amount: 2
        }
      })
    ).resolves.toEqual({
      expiringEffectIds: [timeLimited.effectStateId],
      durationUpdates: []
    });

    await expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'step_advanced',
          counter: 'round',
          amount: 10
        }
      })
    ).resolves.toEqual({
      expiringEffectIds: [stepLimited.effectStateId],
      durationUpdates: []
    });

    await expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'recovery_completed',
          recoveryId: 'short_rest'
        }
      })
    ).resolves.toEqual({
      expiringEffectIds: [recoveryLimited.effectStateId],
      durationUpdates: []
    });

    await expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'step_advanced',
          counter: 'scene',
          amount: 1
        }
      })
    ).resolves.toEqual({
      expiringEffectIds: [],
      durationUpdates: []
    });

    expect(effectRepo.get(indefinite.effectStateId)).toMatchObject({
      status: 'active'
    });
  });

  it('rejects malformed expiry contexts', async () => {
    const { service } = await seedService();

    await expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'elapsed_time',
          unit: 'minute',
          amount: 0
        }
      })
    ).rejects.toThrow(/Invalid effect expiry context/);

    await expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'step_advanced',
          counter: 'round',
          amount: Number.NaN
        }
      })
    ).rejects.toThrow(/Invalid effect expiry context/);

    await expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'elapsed_time',
          unit: '   ',
          amount: 1
        }
      })
    ).rejects.toThrow(/Invalid effect expiry context/);

    await expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'recovery_completed',
          recoveryId: '   '
        }
      })
    ).rejects.toThrow(/Invalid effect expiry context/);
  });

  it('rejects malformed duration updates', async () => {
    const { service, effectRepo } = await seedService();

    const applied = await service.applyEffect({
      subject: characterSubject,
      effectId: 'brief_haste',
      reasonCode: 'apply'
    });

    expect(() =>
      service.expireEffects({
        effectStateIds: [],
        durationUpdates: [
          {
            effectStateId: applied.effectStateId,
            duration: {
              kind: 'elapsed_time',
              unit: 'minute',
              remaining: 0
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).toThrow(/Invalid runtime duration/);

    expect(() =>
      service.expireEffects({
        effectStateIds: [],
        durationUpdates: [
          {
            effectStateId: applied.effectStateId,
            duration: {
              kind: 'step_count',
              counter: '  ',
              remaining: 1
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).toThrow(/Invalid runtime duration/);

    expect(effectRepo.get(applied.effectStateId)).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({
        kind: 'elapsed_time',
        unit: 'minute',
        remaining: 2
      })
    });
  });

  it.each([
    {
      effectId: 'brief_haste',
      invalidDuration: {
        kind: 'until_recovery' as const,
        recoveryId: 'short_rest'
      }
    },
    {
      effectId: 'watchful_focus',
      invalidDuration: {
        kind: 'step_count' as const,
        counter: 'scene',
        remaining: 1
      }
    },
    {
      effectId: 'lingering_silence',
      invalidDuration: {
        kind: 'until_recovery' as const,
        recoveryId: 'long_rest'
      }
    },
    {
      effectId: 'enduring_aura',
      invalidDuration: {
        kind: 'elapsed_time' as const,
        unit: 'minute',
        remaining: 1
      }
    }
  ])(
    'rejects duration updates inconsistent with module-owned duration rules for $effectId',
    async ({ effectId, invalidDuration }) => {
      const { service, effectRepo } = await seedService();
      const applied = await service.applyEffect({
        subject: characterSubject,
        effectId,
        reasonCode: 'apply'
      });

      expect(() =>
        service.expireEffects({
          effectStateIds: [],
          durationUpdates: [
            {
              effectStateId: applied.effectStateId,
              duration: invalidDuration
            }
          ],
          reasonCode: 'expire'
        })
      ).toThrow(/Invalid duration update/);

      expect(effectRepo.get(applied.effectStateId)).toMatchObject({
        status: 'active'
      });
    }
  );

  it('does not partially persist earlier duration updates when a later update violates duration rules', async () => {
    const { service, effectRepo } = await seedService();
    const stepLimited = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_step'
    });
    const recoveryLimited = await service.applyEffect({
      subject: characterSubject,
      effectId: 'lingering_silence',
      reasonCode: 'apply_recovery'
    });

    expect(() =>
      service.expireEffects({
        effectStateIds: [],
        durationUpdates: [
          {
            effectStateId: stepLimited.effectStateId,
            duration: {
              kind: 'step_count',
              counter: 'round',
              remaining: 1
            }
          },
          {
            effectStateId: recoveryLimited.effectStateId,
            duration: {
              kind: 'until_recovery',
              recoveryId: 'long_rest'
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).toThrow(/Invalid duration update/);

    expect(effectRepo.get(stepLimited.effectStateId)).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'round',
        remaining: 10
      })
    });
    expect(effectRepo.get(recoveryLimited.effectStateId)).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({
        kind: 'until_recovery',
        recoveryId: 'short_rest'
      })
    });
  });

  it('rejects duplicate duration updates for the same effect state without persisting any change', async () => {
    const { service, effectRepo } = await seedService();
    const applied = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_step'
    });

    expect(() =>
      service.expireEffects({
        effectStateIds: [],
        durationUpdates: [
          {
            effectStateId: applied.effectStateId,
            duration: {
              kind: 'step_count',
              counter: 'round',
              remaining: 9
            }
          },
          {
            effectStateId: applied.effectStateId,
            duration: {
              kind: 'step_count',
              counter: 'round',
              remaining: 8
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).toThrow(/Duplicate duration update/);

    expect(effectRepo.get(applied.effectStateId)).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'round',
        remaining: 10
      })
    });
  });

  it('rejects duplicate duration updates before validating a later duplicate duration payload', async () => {
    const { service, effectRepo } = await seedService();
    const applied = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_step'
    });

    expect(() =>
      service.expireEffects({
        effectStateIds: [],
        durationUpdates: [
          {
            effectStateId: applied.effectStateId,
            duration: {
              kind: 'step_count',
              counter: 'round',
              remaining: 9
            }
          },
          {
            effectStateId: `  ${applied.effectStateId}  `,
            duration: {
              kind: 'step_count',
              counter: 'round',
              remaining: 0
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).toThrow(/Duplicate duration update/);

    expect(effectRepo.get(applied.effectStateId)).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'round',
        remaining: 10
      })
    });
  });

  it('rejects countdown duration updates that increase remaining time', async () => {
    const { service, effectRepo } = await seedService();
    const stepLimited = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_step'
    });
    const timeLimited = await service.applyEffect({
      subject: characterSubject,
      effectId: 'brief_haste',
      reasonCode: 'apply_time'
    });

    expect(() =>
      service.expireEffects({
        effectStateIds: [],
        durationUpdates: [
          {
            effectStateId: stepLimited.effectStateId,
            duration: {
              kind: 'step_count',
              counter: 'round',
              remaining: 11
            }
          },
          {
            effectStateId: timeLimited.effectStateId,
            duration: {
              kind: 'elapsed_time',
              unit: 'minute',
              remaining: 3
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).toThrow(/Invalid duration update/);

    expect(effectRepo.get(stepLimited.effectStateId)).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'round',
        remaining: 10
      })
    });
    expect(effectRepo.get(timeLimited.effectStateId)).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({
        kind: 'elapsed_time',
        unit: 'minute',
        remaining: 2
      })
    });
  });

  it('does not partially persist earlier updates when a later target is invalid', async () => {
    const { service, effectRepo } = await seedService();

    const applied = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply'
    });

    expect(() =>
      service.expireEffects({
        effectStateIds: ['missing_effect_state'],
        durationUpdates: [
          {
            effectStateId: applied.effectStateId,
            duration: {
              kind: 'step_count',
              counter: 'round',
              remaining: 1
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).toThrow(/Active effect not found: missing_effect_state/);

    expect(effectRepo.get(applied.effectStateId)).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'round',
        remaining: 10
      })
    });
  });

  it('dedupes expired effect ids when duplicate targets are provided', async () => {
    const { service, effectRepo } = await seedService();

    const applied = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply'
    });

    const result = service.expireEffects({
      effectStateIds: [applied.effectStateId, applied.effectStateId],
      durationUpdates: [],
      reasonCode: 'expire'
    });

    expect(result.expiredEffectIds).toEqual([applied.effectStateId]);
    expect(effectRepo.get(applied.effectStateId)).toMatchObject({
      status: 'expired'
    });
  });

  it('rejects overlapping expire targets and duration updates before mutating state', async () => {
    const { service, effectRepo } = await seedService();

    const applied = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply'
    });

    expect(() =>
      service.expireEffects({
        effectStateIds: [applied.effectStateId],
        durationUpdates: [
          {
            effectStateId: applied.effectStateId,
            duration: {
              kind: 'step_count',
              counter: 'round',
              remaining: 1
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).toThrow(/cannot be both expired and duration-updated/i);

    expect(effectRepo.get(applied.effectStateId)).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'round',
        remaining: 10
      })
    });
  });

  it('removes an active effect and expires listed effects deterministically', async () => {
    const { service, effectRepo } = await seedService();

    const applied = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply'
    });

    const removed = await service.removeEffect({
      effectStateId: applied.effectStateId,
      reasonCode: 'remove'
    });

    expect(removed).toMatchObject({
      effectStateId: applied.effectStateId,
      effectId: 'watchful_focus',
      subject: characterSubject,
      changeKind: 'removed',
      reasonCode: 'remove',
      visibility: 'public'
    });
    expect(effectRepo.get(applied.effectStateId)).toMatchObject({
      status: 'removed',
      endedAt: expect.any(String)
    });

    const expiring = await service.applyEffect({
      subject: characterSubject,
      effectId: 'brief_haste',
      reasonCode: 'apply_expire'
    });
    const durationUpdated = await service.applyEffect({
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_duration'
    });

    const expired = service.expireEffects({
      effectStateIds: [expiring.effectStateId],
      durationUpdates: [
        {
          effectStateId: durationUpdated.effectStateId,
          duration: {
            kind: 'step_count',
            counter: 'round',
            remaining: 1
          }
        }
      ],
      reasonCode: 'expire'
    });

    expect(expired).toEqual({
      expiredEffectIds: [expiring.effectStateId],
      durationUpdates: [
        {
          effectStateId: durationUpdated.effectStateId,
          duration: {
            kind: 'step_count',
            counter: 'round',
            remaining: 1
          }
        }
      ],
      reasonCode: 'expire'
    });
    expect(effectRepo.get(expiring.effectStateId)).toMatchObject({
      status: 'expired',
      endedAt: expect.any(String),
      durationJson: JSON.stringify({
        kind: 'elapsed_time',
        unit: 'minute',
        remaining: 2
      })
    });
    expect(effectRepo.get(durationUpdated.effectStateId)).toMatchObject({
      status: 'active',
      endedAt: null,
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'round',
        remaining: 1
      })
    });
  });

  it('rejects unknown effect definitions', async () => {
    const { service } = await seedService();

    await expect(
      service.applyEffect({
        subject: characterSubject,
        effectId: 'missing_effect',
        reasonCode: 'apply'
      })
    ).rejects.toThrow(/Unknown effect definition/);
  });
});
