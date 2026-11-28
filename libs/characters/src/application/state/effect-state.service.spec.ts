import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { drizzleDatabaseOn, seedCampaign } from '@storywarden/core/testing';
import { DrizzleCharacterRepository } from '../../infrastructure/persistence/drizzle-character.repository';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { DrizzleRuntimeSubjectEffectRepository } from '../../infrastructure/persistence/drizzle-runtime-subject-effect.repository';
import { EffectStateService } from './effect-state.service';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { EffectDefinition } from '../../domain/character-state.types';
import { charactersCampaign } from '../../testing/characters-contexts';
import { charactersSystem, StaticCharactersSystemSource } from '../../testing/characters-systems';

/** The campaign the calls name; the service reads only its pin, `example-fantasy@0.2.0`. */
const campaign = charactersCampaign('campaign-1');

const characterSubject: RuntimeSubjectRef = {
  kind: 'character',
  id: 'pc_1'
};

function seedService() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const characters = new DrizzleCharacterRepository(drizzle);
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    },
    derivedCache: {}
  });

  const effectRepo = new DrizzleRuntimeSubjectEffectRepository(drizzle);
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
  const service = new EffectStateService(
    effectRepo,
    new StaticCharactersSystemSource(charactersSystem({ effects: { effects } }))
  );

  return { service, effectRepo };
}

describe('EffectStateService', () => {
  it('applies an effect and stores runtime duration state', () => {
    const { service, effectRepo } = seedService();

    const result = service.applyEffect(campaign, {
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

  it('supersedes an active effect in a shared exclusive slot when configured', () => {
    const { service, effectRepo } = seedService();

    const first = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'first_apply'
    });

    const second = service.applyEffect(campaign, {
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

  it('rejects an exclusive slot conflict when configured to reject', () => {
    const { service } = seedService();

    service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'warded_focus',
      reasonCode: 'first_apply'
    });

    expect(() =>
      service.applyEffect(campaign, {
        subject: characterSubject,
        effectId: 'warded_focus',
        reasonCode: 'second_apply'
      })
    ).toThrow(/Exclusive slot already occupied/);
  });

  it('applies effects to encounter entities through the shared subject seam', () => {
    const { service } = seedService();
    const subject: RuntimeSubjectRef = {
      kind: 'encounter_entity',
      id: 'wolf_1'
    };

    const result = service.applyEffect(campaign, {
      subject,
      effectId: 'brief_haste',
      reasonCode: 'trap_triggered'
    });

    expect(result.subject).toEqual(subject);
  });

  it('evaluates effect expiry from explicit progression contexts', () => {
    const { service, effectRepo } = seedService();

    const timeLimited = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'brief_haste',
      reasonCode: 'apply_time'
    });
    const stepLimited = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_step'
    });
    const recoveryLimited = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'lingering_silence',
      reasonCode: 'apply_recovery'
    });
    const indefinite = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'enduring_aura',
      reasonCode: 'apply_indefinite'
    });

    expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'elapsed_time',
          unit: 'minute',
          amount: 2
        }
      })
    ).toEqual({
      expiringEffectIds: [timeLimited.effectStateId],
      durationUpdates: []
    });

    expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'step_advanced',
          counter: 'round',
          amount: 10
        }
      })
    ).toEqual({
      expiringEffectIds: [stepLimited.effectStateId],
      durationUpdates: []
    });

    expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'recovery_completed',
          recoveryId: 'short_rest'
        }
      })
    ).toEqual({
      expiringEffectIds: [recoveryLimited.effectStateId],
      durationUpdates: []
    });

    expect(
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'step_advanced',
          counter: 'scene',
          amount: 1
        }
      })
    ).toEqual({
      expiringEffectIds: [],
      durationUpdates: []
    });

    expect(effectRepo.get(indefinite.effectStateId)).toMatchObject({
      status: 'active'
    });
  });

  it('rejects malformed expiry contexts', () => {
    const { service } = seedService();

    expect(() =>
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'elapsed_time',
          unit: 'minute',
          amount: 0
        }
      })
    ).toThrow(/Invalid effect expiry context/);

    expect(() =>
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'step_advanced',
          counter: 'round',
          amount: Number.NaN
        }
      })
    ).toThrow(/Invalid effect expiry context/);

    expect(() =>
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'elapsed_time',
          unit: '   ',
          amount: 1
        }
      })
    ).toThrow(/Invalid effect expiry context/);

    expect(() =>
      service.evaluateEffectExpiry({
        subject: characterSubject,
        context: {
          kind: 'recovery_completed',
          recoveryId: '   '
        }
      })
    ).toThrow(/Invalid effect expiry context/);
  });

  it('rejects malformed duration updates', () => {
    const { service, effectRepo } = seedService();

    const applied = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'brief_haste',
      reasonCode: 'apply'
    });

    expect(() =>
      service.expireEffects(campaign, {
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
      service.expireEffects(campaign, {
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
    ({ effectId, invalidDuration }) => {
      const { service, effectRepo } = seedService();
      const applied = service.applyEffect(campaign, {
        subject: characterSubject,
        effectId,
        reasonCode: 'apply'
      });

      expect(() =>
        service.expireEffects(campaign, {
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

  it('does not partially persist earlier duration updates when a later update violates duration rules', () => {
    const { service, effectRepo } = seedService();
    const stepLimited = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_step'
    });
    const recoveryLimited = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'lingering_silence',
      reasonCode: 'apply_recovery'
    });

    expect(() =>
      service.expireEffects(campaign, {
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

  it('rejects duplicate duration updates for the same effect state without persisting any change', () => {
    const { service, effectRepo } = seedService();
    const applied = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_step'
    });

    expect(() =>
      service.expireEffects(campaign, {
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

  it('rejects duplicate duration updates before validating a later duplicate duration payload', () => {
    const { service, effectRepo } = seedService();
    const applied = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_step'
    });

    expect(() =>
      service.expireEffects(campaign, {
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

  it('rejects countdown duration updates that increase remaining time', () => {
    const { service, effectRepo } = seedService();
    const stepLimited = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_step'
    });
    const timeLimited = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'brief_haste',
      reasonCode: 'apply_time'
    });

    expect(() =>
      service.expireEffects(campaign, {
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

  it('does not partially persist earlier updates when a later target is invalid', () => {
    const { service, effectRepo } = seedService();

    const applied = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply'
    });

    expect(() =>
      service.expireEffects(campaign, {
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

  it('dedupes expired effect ids when duplicate targets are provided', () => {
    const { service, effectRepo } = seedService();

    const applied = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply'
    });

    const result = service.expireEffects(campaign, {
      effectStateIds: [applied.effectStateId, applied.effectStateId],
      durationUpdates: [],
      reasonCode: 'expire'
    });

    expect(result.expiredEffectIds).toEqual([applied.effectStateId]);
    expect(effectRepo.get(applied.effectStateId)).toMatchObject({
      status: 'expired'
    });
  });

  it('rejects overlapping expire targets and duration updates before mutating state', () => {
    const { service, effectRepo } = seedService();

    const applied = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply'
    });

    expect(() =>
      service.expireEffects(campaign, {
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

  it('removes an active effect and expires listed effects deterministically', () => {
    const { service, effectRepo } = seedService();

    const applied = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply'
    });

    const removed = service.removeEffect({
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

    const expiring = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'brief_haste',
      reasonCode: 'apply_expire'
    });
    const durationUpdated = service.applyEffect(campaign, {
      subject: characterSubject,
      effectId: 'watchful_focus',
      reasonCode: 'apply_duration'
    });

    const expired = service.expireEffects(campaign, {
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

  it('rejects unknown effect definitions', () => {
    const { service } = seedService();

    expect(() =>
      service.applyEffect(campaign, {
        subject: characterSubject,
        effectId: 'missing_effect',
        reasonCode: 'apply'
      })
    ).toThrow(/Unknown effect definition/);
  });
});
