import { describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzleRuntimeSubjectEffectRepository } from '../../infrastructure/persistence/drizzle-runtime-subject-effect.repository';
import { charactersCampaign } from '../../testing/characters-contexts';
import { charactersSystem, StaticCharactersSystemSource } from '../../testing/characters-systems';
import { CharacterEffectExpiry } from './character-effect-expiry';
import { EffectStateService } from './effect-state.service';

const campaign = charactersCampaign('campaign-1');

const context = { kind: 'step_advanced', counter: 'round', amount: 1 } as const;
const evaluation = {
  expiringEffectIds: ['effect_1'],
  durationUpdates: [
    {
      effectStateId: 'effect_2',
      duration: { kind: 'step_count' as const, counter: 'round', remaining: 1 }
    }
  ]
};

function expiryOver() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const effects = new EffectStateService(
    new DrizzleRuntimeSubjectEffectRepository(drizzleDatabaseOn(db)),
    new StaticCharactersSystemSource(charactersSystem())
  );
  const evaluateEffectExpiry = vi
    .spyOn(effects, 'evaluateEffectExpiry')
    .mockImplementation(() => evaluation);
  const expireEffects = vi.spyOn(effects, 'expireEffects').mockImplementation(() => ({
    expiredEffectIds: ['effect_1'],
    durationUpdates: [],
    reasonCode: 'cadence_progressed'
  }));

  return { evaluateEffectExpiry, expireEffects, expiry: new CharacterEffectExpiry(effects) };
}

describe('CharacterEffectExpiry', () => {
  it("evaluates a character's effects with the effect service", () => {
    const { evaluateEffectExpiry, expiry } = expiryOver();
    const input = { subject: { kind: 'character' as const, id: 'pc_1' }, context };

    expect(expiry.evaluateEffectExpiry(input)).toBe(evaluation);
    expect(evaluateEffectExpiry).toHaveBeenCalledWith(input);
  });

  it("leaves an encounter entity's effects alone", () => {
    const { evaluateEffectExpiry, expiry } = expiryOver();

    expect(
      expiry.evaluateEffectExpiry({
        subject: { kind: 'encounter_entity', id: 'wolf_1' },
        context
      })
    ).toEqual({ expiringEffectIds: [], durationUpdates: [] });
    expect(evaluateEffectExpiry).not.toHaveBeenCalled();
  });

  it('expires effects with the effect service', () => {
    const { expireEffects, expiry } = expiryOver();
    const input = {
      effectStateIds: ['effect_1'],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    };

    expect(expiry.expireEffects(campaign, input).expiredEffectIds).toEqual(['effect_1']);
    expect(expireEffects).toHaveBeenCalledWith(campaign, input);
  });
});
