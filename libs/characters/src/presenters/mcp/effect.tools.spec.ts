import { describe, it, vi } from 'vitest';
import * as z from 'zod';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { EffectTools } from './effect.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

const appliedEffectSchema = z.object({ effectStateId: z.string() });
const effectEventPayloadSchema = z.object({ effectStateId: z.string() }).loose();
const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

/** The effect tools over seeded runtime state. */
function setupSeeded() {
  const seed = seedRuntimeState();
  const tools = new EffectTools(
    seed.characterScope,
    seed.effectRepo,
    seed.effectStateService,
    seed.eventLog,
    seed.transaction
  );

  return {
    ...seed,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(seed.session)
  };
}

/**
 * The effect tools over real services whose every method a tool could reach throws until a test
 * replaces it; it returns the spies of the character scope and the effect repository, and those
 * of every effect state service method as `effectStateService`.
 */
function setupFake() {
  const { characterScope, effectRepo, effectStateService } = seedRuntimeState();
  const stubs = {
    require: vi
      .spyOn(characterScope, 'require')
      .mockImplementation(notStubbed('characterScope.require')),
    getEffect: vi
      .spyOn(effectRepo, 'get')
      .mockImplementation(notStubbed('runtimeSubjectEffects.get')),
    effectStateService: {
      applyEffect: vi
        .spyOn(effectStateService, 'applyEffect')
        .mockImplementation(notStubbed('effectStateService.applyEffect')),
      removeEffect: vi
        .spyOn(effectStateService, 'removeEffect')
        .mockImplementation(notStubbed('effectStateService.removeEffect')),
      evaluateEffectExpiry: vi
        .spyOn(effectStateService, 'evaluateEffectExpiry')
        .mockImplementation(notStubbed('effectStateService.evaluateEffectExpiry')),
      expireEffects: vi
        .spyOn(effectStateService, 'expireEffects')
        .mockImplementation(notStubbed('effectStateService.expireEffects')),
      listEffects: vi
        .spyOn(effectStateService, 'listEffects')
        .mockImplementation(notStubbed('effectStateService.listEffects'))
    }
  };
  const tools = new EffectTools(
    characterScope,
    effectRepo,
    effectStateService,
    createFakeEventLog(),
    new PassThroughTransactionRunner()
  );

  return {
    stubs,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(fakeSession)
  };
}

describe('effect tools', () => {
  it('registers its tools in declaration order', () => {
    const { registry } = setupFake();

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'apply_effect',
      'remove_effect',
      'evaluate_effect_expiry',
      'expire_effects'
    ]);
  });

  it('uses the most restrictive visibility across both sides of a supersession pair', async () => {
    const { registry, eventLog, sessionId } = setupSeeded();

    const first = appliedEffectSchema.parse(
      await registry.execute('apply_effect', {
        characterId: 'pc_1',
        effectId: 'silver_guard',
        reasonCode: 'apply_visible'
      })
    );
    const second = appliedEffectSchema.parse(
      await registry.execute('apply_effect', {
        characterId: 'pc_1',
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
    const { registry, eventLog, sessionId } = setupSeeded();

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
    const { registry, effectRepo, eventLog, sessionId } = setupSeeded();
    const subject = { kind: 'encounter_entity', id: 'wolf_1' } as const;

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

  it('passes a numeric effect state id 0 as "0"', async () => {
    const { registry, effectRepo } = setupSeeded();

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
    const { registry } = setupSeeded();

    await expect(
      registry.execute('evaluate_effect_expiry', {
        characterId: 'pc_1',
        context: { kind: 'step_advanced', counter: 'round', amount: 2 }
      })
    ).resolves.toEqual({ expiringEffectIds: ['fx_hidden'], durationUpdates: [] });
  });

  it('uses the most restrictive visibility across expired and duration-updated effects', async () => {
    const { registry, eventLog, sessionId } = setupSeeded();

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
    const { registry, eventLog, sessionId } = setupSeeded();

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
    const { registry, effectRepo, eventLog, sessionId } = setupSeeded();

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
    ).rejects.toThrow(/Character not found: pc_2/);

    expect(effectRepo.get('fx_other_campaign')).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 2 })
    });
    expect(eventLog.listRecent(sessionId)).toEqual([]);
  });

  it('rejects a duplicate duration update as a domain error before calling the effect service', async () => {
    const { registry, stubs } = setupFake();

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
    expect(stubs.effectStateService.expireEffects).not.toHaveBeenCalled();
  });

  it('reports an invalid duration payload as a validation error, as over MCP', async () => {
    const { registry, stubs } = setupFake();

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
    expect(stubs.effectStateService.expireEffects).not.toHaveBeenCalled();
  });

  it('rejects malformed effect input before calling the effect service', async () => {
    const { registry, stubs } = setupFake();
    const invalidCalls: Array<[string, Record<string, unknown>]> = [
      ['apply_effect', { characterId: 'pc-1', effectId: 'haste', reasonCode: '   ' }],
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
        { characterId: 'pc-1', context: { kind: 'elapsed_time', unit: 'minute', amount: 0 } }
      ]
    ];

    for (const [name, input] of invalidCalls) {
      await expect(registry.execute(name, input)).rejects.toThrow(
        new RegExp(`^Input validation error: Invalid arguments for tool ${name}: `)
      );
    }

    for (const method of Object.values(stubs.effectStateService)) {
      expect(method).not.toHaveBeenCalled();
    }
  });
});
