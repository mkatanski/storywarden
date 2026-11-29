import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { EffectDurationChangedEvent } from '../../domain/events/effect-duration-changed.event';
import { EffectEndedEvent } from '../../domain/events/effect-ended.event';
import { charactersSystem } from '../../testing/characters-systems';
import { closeCharacters, openCharactersSpec } from '../../testing/characters-fixture';
import { seedEncounterEntity } from '../../testing/seed-encounter-entity';
import { ExpireEffectsCommand } from './expire-effects.command';
import { ExpireEffectsHandler } from './expire-effects.handler';

afterEach(closeCharacters);

const pc1 = { kind: 'character', id: 'pc_1' } as const;
const wolf = { kind: 'encounter_entity', id: 'wolf_1' } as const;
const oneRound = { kind: 'step_count', counter: 'round', remaining: 1 } as const;

/**
 * A `guard` on `pc_1` and a hidden `guard` on the session's encounter entity `wolf_1`, two rounds
 * each.
 */
async function openSpec() {
  const spec = await openCharactersSpec(
    charactersSystem({
      effects: {
        effects: [
          {
            id: 'guard',
            visibility: 'public',
            exclusiveBehavior: 'reject',
            duration: { kind: 'step_count', counter: 'round', amount: 2 }
          }
        ]
      }
    })
  );

  seedEncounterEntity(spec.db, spec.providers.encounterEntities, {
    sessionId: spec.session.sessionId,
    id: wolf.id
  });

  for (const [id, subject, visibility] of [
    ['fx_pc', pc1, 'public'],
    ['fx_wolf', wolf, 'gm_hidden']
  ] as const) {
    spec.providers.runtimeSubjectEffects.create({
      id,
      subject,
      effectId: 'guard',
      status: 'active',
      visibility,
      durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 2 }),
      stateJson: JSON.stringify({}),
      appliedAt: '2026-04-19T10:00:00.000Z'
    });
  }

  return spec;
}

describe('ExpireEffectsHandler', () => {
  it("expires and counts down the effects of several subjects, logs one entry, and publishes each state's events", async () => {
    const spec = await openSpec();

    await expect(
      spec.moduleRef.get(ExpireEffectsHandler).execute(
        new ExpireEffectsCommand(spec.session, {
          effectStateIds: ['fx_pc'],
          durationUpdates: [{ effectStateId: 'fx_wolf', duration: oneRound }],
          reasonCode: 'round_ended'
        })
      )
    ).resolves.toEqual({
      expiredEffectIds: ['fx_pc'],
      durationUpdates: [{ effectStateId: 'fx_wolf', duration: oneRound }],
      reasonCode: 'round_ended'
    });
    expect(spec.eventLog.listRecent(spec.session.sessionId)).toEqual([
      expect.objectContaining({ kind: 'effects_expired', visibility: 'gm_hidden' })
    ]);
    expect(spec.published.map((event) => event.constructor)).toEqual([
      EffectEndedEvent,
      EffectDurationChangedEvent
    ]);
  });

  it('refuses an effect that was never applied before it changes anything, and publishes nothing', async () => {
    const spec = await openSpec();

    await expect(
      spec.commandBus.execute(
        new ExpireEffectsCommand(spec.session, {
          effectStateIds: ['fx_pc', 'fx_missing'],
          durationUpdates: [],
          reasonCode: 'round_ended'
        })
      )
    ).rejects.toThrow('Effect state not found: fx_missing');
    expect(spec.providers.runtimeSubjectEffects.get('fx_pc')).toMatchObject({ status: 'active' });
    expect(spec.eventLog.listRecent(spec.session.sessionId)).toEqual([]);
    expect(spec.published).toEqual([]);
  });
});
