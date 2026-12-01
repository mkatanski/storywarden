import { afterEach, describe, it, vi } from 'vitest';
import * as z from 'zod';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { createToolRegistry } from '@storywarden/core/mcp';
import { PassThroughTransactionRunner, seedSession } from '@storywarden/core/testing';
import { ApplyEffectCommand } from '../../application/commands/apply-effect.command';
import { ApplyEffectHandler } from '../../application/commands/apply-effect.handler';
import { ExpireEffectsCommand } from '../../application/commands/expire-effects.command';
import { ExpireEffectsHandler } from '../../application/commands/expire-effects.handler';
import { RemoveEffectCommand } from '../../application/commands/remove-effect.command';
import { RemoveEffectHandler } from '../../application/commands/remove-effect.handler';
import { EvaluateEffectExpiryHandler } from '../../application/queries/evaluate-effect-expiry.handler';
import { EvaluateEffectExpiryQuery } from '../../application/queries/evaluate-effect-expiry.query';
import { CharacterEffectExpiry } from '../../application/state/character-effect-expiry';
import { EffectTools } from './effect.tools';
import { seedEncounterEntity } from '../../testing/seed-encounter-entity';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { closeCharacters, openCharacters } from '../../testing/characters-fixture';

afterEach(closeCharacters);

const appliedEffectSchema = z.object({ effectStateId: z.string() });
const effectEventPayloadSchema = z.object({ effectStateId: z.string() }).loose();
const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

/** The effect tools over seeded runtime state, through the real handlers. */
async function setupSeeded() {
  const seed = seedRuntimeState();
  const { moduleRef } = await openCharacters(seed);

  return {
    ...seed,
    moduleRef,
    registry: createToolRegistry([moduleRef.get(EffectTools)], {
      turnContextAvailable: true
    }).bind(seed.session)
  };
}

/**
 * The effect tools over handlers whose `execute` throws until a test replaces it; it returns those
 * spies as `handlers`.
 */
async function setupFake() {
  const seed = seedRuntimeState();
  const { moduleRef } = await openCharacters({
    ...seed,
    eventLog: createFakeEventLog(),
    transaction: new PassThroughTransactionRunner()
  });
  const stubs = {
    handlers: {
      applyEffect: vi
        .spyOn(moduleRef.get(ApplyEffectHandler), 'execute')
        .mockImplementation(notStubbed('ApplyEffectHandler.execute')),
      removeEffect: vi
        .spyOn(moduleRef.get(RemoveEffectHandler), 'execute')
        .mockImplementation(notStubbed('RemoveEffectHandler.execute')),
      evaluateEffectExpiry: vi
        .spyOn(moduleRef.get(EvaluateEffectExpiryHandler), 'execute')
        .mockImplementation(notStubbed('EvaluateEffectExpiryHandler.execute')),
      expireEffects: vi
        .spyOn(moduleRef.get(ExpireEffectsHandler), 'execute')
        .mockImplementation(notStubbed('ExpireEffectsHandler.execute'))
    }
  };

  return {
    moduleRef,
    stubs,
    registry: createToolRegistry([moduleRef.get(EffectTools)], {
      turnContextAvailable: true
    }).bind(fakeSession)
  };
}

describe('effect tools', () => {
  it('registers its tools in declaration order', async () => {
    const { registry } = await setupFake();

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'apply_effect',
      'remove_effect',
      'evaluate_effect_expiry',
      'expire_effects'
    ]);
  });

  it('uses the most restrictive visibility across both sides of a supersession pair', async () => {
    const { registry, eventLog, sessionId } = await setupSeeded();

    const first = appliedEffectSchema.parse(
      await registry.execute('apply_effect', {
        subject: { kind: 'character', id: 'pc_1' },
        effectId: 'silver_guard',
        reasonCode: 'apply_visible'
      })
    );
    const second = appliedEffectSchema.parse(
      await registry.execute('apply_effect', {
        subject: { kind: 'character', id: 'pc_1' },
        effectId: 'veil_guard',
        reasonCode: 'apply_hidden'
      })
    );
    const supersessionEvents = eventLog
      .listRecent(sessionId, 4)
      .filter((event) => event.kind === 'effect_state_changed')
      .filter((event) => {
        const { effectStateId } = effectEventPayloadSchema.parse(event.payload);
        return effectStateId === first.effectStateId || effectStateId === second.effectStateId;
      });

    expect(supersessionEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          visibility: 'gm_hidden',
          payload: expect.objectContaining({
            effectStateId: first.effectStateId,
            changeKind: 'superseded',
            replacedByEffectStateId: second.effectStateId
          })
        }),
        expect.objectContaining({
          visibility: 'gm_hidden',
          payload: expect.objectContaining({
            effectStateId: second.effectStateId,
            changeKind: 'applied',
            supersededEffectStateId: first.effectStateId
          })
        })
      ])
    );
  });

  it('removes an effect and logs effect_state_changed', async () => {
    const { registry, eventLog, sessionId } = await setupSeeded();

    await expect(
      registry.execute('remove_effect', { effectStateId: ' fx_hidden ', reasonCode: 'dispel' })
    ).resolves.toEqual(
      expect.objectContaining({
        effectStateId: 'fx_hidden',
        subject: { kind: 'character', id: 'pc_1' },
        changeKind: 'removed',
        reasonCode: 'dispel'
      })
    );
    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'effect_state_changed',
        visibility: 'gm_hidden',
        payload: {
          effectStateId: 'fx_hidden',
          subject: { kind: 'character', id: 'pc_1' },
          effectId: 'shadow_clock',
          changeKind: 'removed',
          beforeStatus: 'active',
          afterStatus: 'removed',
          reasonCode: 'dispel',
          source: 'runtime_tool'
        }
      })
    ]);
  });

  it('removes an encounter entity effect and reports its subject', async () => {
    const { registry, db, effectRepo, eventLog, sessionId } = await setupSeeded();
    const subject = { kind: 'encounter_entity', id: 'wolf_1' } as const;

    seedEncounterEntity(db, { sessionId, id: subject.id });

    effectRepo.create({
      id: 'fx_wolf',
      subject,
      effectId: 'brief_haste',
      status: 'active',
      visibility: 'public',
      durationJson: JSON.stringify({ kind: 'elapsed_time', unit: 'minute', remaining: 2 }),
      stateJson: JSON.stringify({}),
      appliedAt: '2026-04-19T10:05:00.000Z'
    });

    await expect(
      registry.execute('remove_effect', { effectStateId: 'fx_wolf', reasonCode: 'dispel' })
    ).resolves.toMatchObject({ effectStateId: 'fx_wolf', subject, changeKind: 'removed' });
    expect(effectRepo.get('fx_wolf')).toMatchObject({ status: 'removed' });
    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'effect_state_changed',
        payload: expect.objectContaining({ effectStateId: 'fx_wolf', subject })
      })
    ]);
  });

  it("finds no effect of another campaign's encounter entity to remove or expire, as for a missing id", async () => {
    const { registry, db, otherCampaignId, effectRepo, eventLog, sessionId } = await setupSeeded();
    const subject = { kind: 'encounter_entity', id: 'wolf_other_campaign' } as const;

    seedEncounterEntity(db, {
      sessionId: seedSession(db, { campaignId: otherCampaignId }),
      id: subject.id
    });
    effectRepo.create({
      id: 'fx_wolf_other_campaign',
      subject,
      effectId: 'brief_haste',
      status: 'active',
      visibility: 'public',
      durationJson: JSON.stringify({ kind: 'elapsed_time', unit: 'minute', remaining: 2 }),
      stateJson: JSON.stringify({}),
      appliedAt: '2026-04-19T10:05:00.000Z'
    });

    await expect(
      registry.execute('remove_effect', {
        effectStateId: 'fx_wolf_other_campaign',
        reasonCode: 'dispel'
      })
    ).rejects.toThrow('Effect state not found: fx_wolf_other_campaign');
    await expect(
      registry.execute('expire_effects', {
        effectStateIds: ['fx_wolf_other_campaign'],
        durationUpdates: [],
        reasonCode: 'dispel'
      })
    ).rejects.toThrow('Effect state not found: fx_wolf_other_campaign');
    expect(effectRepo.get('fx_wolf_other_campaign')).toMatchObject({ status: 'active' });
    expect(eventLog.listRecent(sessionId, 10)).toEqual([]);
  });

  it('passes a numeric effect state id 0 as "0"', async () => {
    const { registry, effectRepo } = await setupSeeded();

    effectRepo.create({
      id: '0',
      subject: { kind: 'character', id: 'pc_1' },
      effectId: 'brief_haste',
      status: 'active',
      visibility: 'public',
      durationJson: JSON.stringify({ kind: 'elapsed_time', unit: 'minute', remaining: 2 }),
      stateJson: JSON.stringify({}),
      appliedAt: '2026-04-19T10:05:00.000Z'
    });

    await expect(
      registry.execute('remove_effect', { effectStateId: 0, reasonCode: 'dispel' })
    ).resolves.toMatchObject({ effectStateId: '0', changeKind: 'removed' });
    expect(effectRepo.get('0')).toMatchObject({ status: 'removed' });
  });

  it('evaluates expiry for one character', async () => {
    const { registry } = await setupSeeded();

    await expect(
      registry.execute('evaluate_effect_expiry', {
        subject: { kind: 'character', id: 'pc_1' },
        context: { kind: 'step_advanced', counter: 'round', amount: 2 }
      })
    ).resolves.toEqual({ expiringEffectIds: ['fx_hidden'], durationUpdates: [] });
  });

  it('uses the most restrictive visibility across expired and duration-updated effects', async () => {
    const { registry, eventLog, sessionId } = await setupSeeded();

    await registry.execute('expire_effects', {
      effectStateIds: ['fx_public'],
      durationUpdates: [
        {
          effectStateId: 'fx_hidden',
          duration: { kind: 'step_count', counter: 'round', remaining: 1 }
        }
      ],
      reasonCode: 'expire'
    });

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({ kind: 'effects_expired', visibility: 'gm_hidden' })
    ]);
  });

  it('persists a deduped expired effects audit payload when duplicate ids are submitted', async () => {
    const { registry, eventLog, sessionId } = await setupSeeded();

    await registry.execute('expire_effects', {
      effectStateIds: ['fx_public', ' fx_public '],
      durationUpdates: [],
      reasonCode: 'expire'
    });

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'effects_expired',
        visibility: 'public',
        payload: {
          expiredEffectIds: ['fx_public'],
          durationUpdates: [],
          reasonCode: 'expire',
          effects: [
            {
              effectStateId: 'fx_public',
              subject: { kind: 'character', id: 'pc_1' },
              effectId: 'brief_haste',
              beforeStatus: 'active',
              afterStatus: 'expired'
            }
          ]
        }
      })
    ]);
  });

  it('rejects duration updates that reference effect state outside the active campaign scope', async () => {
    const { registry, effectRepo, eventLog, sessionId } = await setupSeeded();

    await expect(
      registry.execute('expire_effects', {
        effectStateIds: ['fx_public'],
        durationUpdates: [
          {
            effectStateId: 'fx_other_campaign',
            duration: { kind: 'step_count', counter: 'round', remaining: 1 }
          }
        ],
        reasonCode: 'expire'
      })
    ).rejects.toThrow('Effect state not found: fx_other_campaign');

    expect(effectRepo.get('fx_other_campaign')).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 2 })
    });
    expect(eventLog.listRecent(sessionId)).toEqual([]);
  });

  it('rejects a duplicate duration update as a domain error before calling the effect expiry', async () => {
    const { registry, moduleRef } = await setupSeeded();
    const expire = vi.spyOn(moduleRef.get(CharacterEffectExpiry), 'expire');

    await expect(
      registry.execute('expire_effects', {
        effectStateIds: ['fx-1'],
        durationUpdates: [
          {
            effectStateId: 'fx-1',
            duration: { kind: 'elapsed_time', unit: 'minute', remaining: 1 }
          },
          {
            effectStateId: '  fx-1  ',
            duration: { kind: 'elapsed_time', unit: 'minute', remaining: 2 }
          }
        ],
        reasonCode: 'expire'
      })
    ).rejects.toThrow(/^Duplicate duration update for effect state fx-1$/);
    expect(expire).not.toHaveBeenCalled();
  });

  it('reports an invalid duration payload as a validation error, as over MCP', async () => {
    const { registry, stubs } = await setupFake();

    await expect(
      registry.execute('expire_effects', {
        effectStateIds: ['fx-1'],
        durationUpdates: [
          {
            effectStateId: 'fx-1',
            duration: { kind: 'elapsed_time', unit: 'minute', remaining: 1 }
          },
          {
            effectStateId: '  fx-1  ',
            duration: { kind: 'elapsed_time', unit: 'minute', remaining: 0 }
          }
        ],
        reasonCode: 'expire'
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool expire_effects: /);
    expect(stubs.handlers.expireEffects).not.toHaveBeenCalled();
  });

  it('rejects malformed effect input before dispatching it', async () => {
    const { registry, stubs } = await setupFake();
    const invalidCalls: Array<[string, Record<string, unknown>]> = [
      [
        'apply_effect',
        { subject: { kind: 'character', id: 'pc-1' }, effectId: 'haste', reasonCode: '   ' }
      ],
      ['apply_effect', { characterId: 'pc-1', effectId: 'haste', reasonCode: 'apply' }],
      ['remove_effect', { effectStateId: 'fx-1' }],
      ['remove_effect', { reasonCode: 'remove' }],
      ['remove_effect', { effectStateId: 1.5, reasonCode: 'remove' }],
      ['expire_effects', { effectStateIds: [null], durationUpdates: [], reasonCode: 'expire' }],
      [
        'expire_effects',
        {
          effectStateIds: ['fx-1'],
          durationUpdates: [{ effectStateId: ' ', duration: { kind: 'indefinite' } }],
          reasonCode: 'expire'
        }
      ],
      [
        'expire_effects',
        {
          effectStateIds: ['fx-1'],
          durationUpdates: [
            { effectStateId: 'fx-1', duration: { kind: 'elapsed_time', unit: 'minute' } }
          ],
          reasonCode: 'expire'
        }
      ],
      ['expire_effects', { effectStateIds: ['fx-1'], reasonCode: 'expire' }],
      ['expire_effects', { effectStateIds: ['fx-1'], durationUpdates: null, reasonCode: 'expire' }],
      [
        'evaluate_effect_expiry',
        {
          subject: { kind: 'character', id: 'pc-1' },
          context: { kind: 'elapsed_time', unit: 'minute', amount: 0 }
        }
      ]
    ];

    for (const [name, input] of invalidCalls) {
      await expect(registry.execute(name, input)).rejects.toThrow(
        new RegExp(`^Input validation error: Invalid arguments for tool ${name}: `)
      );
    }

    for (const method of Object.values(stubs.handlers)) {
      expect(method).not.toHaveBeenCalled();
    }
  });

  it('dispatches each change as a command and the evaluation as a query, for the character', async () => {
    const { registry, stubs } = await setupFake();
    const subject = { kind: 'character', id: 'pc_1' } as const;
    const removed = {
      effectStateId: '7',
      effectId: 'brief_haste',
      subject,
      changeKind: 'removed',
      reasonCode: 'dispel',
      visibility: 'public'
    } as const;
    const durationUpdates = [
      {
        effectStateId: 'fx_hidden',
        duration: { kind: 'step_count', counter: 'round', remaining: 1 }
      } as const
    ];

    stubs.handlers.applyEffect.mockResolvedValue({
      ...removed,
      changeKind: 'applied',
      status: 'active'
    });
    stubs.handlers.removeEffect.mockResolvedValue(removed);
    stubs.handlers.evaluateEffectExpiry.mockResolvedValue({
      expiringEffectIds: [],
      durationUpdates: []
    });
    stubs.handlers.expireEffects.mockResolvedValue({
      expiredEffectIds: [],
      durationUpdates: [],
      reasonCode: 'expire'
    });

    await registry.execute('apply_effect', {
      subject,
      effectId: 'brief_haste',
      reasonCode: 'apply',
      state: { stacks: 2 }
    });
    await registry.execute('apply_effect', {
      subject,
      effectId: 'brief_haste',
      reasonCode: 'apply'
    });
    await registry.execute('remove_effect', { effectStateId: 7, reasonCode: 'dispel' });
    await registry.execute('evaluate_effect_expiry', {
      subject,
      context: { kind: 'elapsed_time', unit: 'minute', amount: 1 }
    });
    await registry.execute('expire_effects', {
      effectStateIds: ['fx_public'],
      durationUpdates,
      reasonCode: 'expire'
    });

    expect(stubs.handlers.applyEffect.mock.calls).toStrictEqual([
      [
        new ApplyEffectCommand(fakeSession, {
          subject,
          effectId: 'brief_haste',
          reasonCode: 'apply',
          state: { stacks: 2 }
        })
      ],
      [
        new ApplyEffectCommand(fakeSession, {
          subject,
          effectId: 'brief_haste',
          reasonCode: 'apply'
        })
      ]
    ]);
    expect(stubs.handlers.removeEffect).toHaveBeenCalledWith(
      new RemoveEffectCommand(fakeSession, { effectStateId: '7', reasonCode: 'dispel' })
    );
    expect(stubs.handlers.evaluateEffectExpiry).toHaveBeenCalledWith(
      new EvaluateEffectExpiryQuery(fakeSession, {
        subject,
        context: { kind: 'elapsed_time', unit: 'minute', amount: 1 }
      })
    );
    expect(stubs.handlers.expireEffects).toHaveBeenCalledWith(
      new ExpireEffectsCommand(fakeSession, {
        effectStateIds: ['fx_public'],
        durationUpdates,
        reasonCode: 'expire'
      })
    );
  });
});
