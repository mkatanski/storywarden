import { describe, it, vi } from 'vitest';
import { expect } from '../../../support/expect.js';
import { CharacterEffectExpiry } from '#domains/actors/state/character-effect-expiry.js';
import type { EffectStateService } from '#domains/actors/state/effect-state-service.js';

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
  const evaluateEffectExpiry = vi.fn(() => evaluation);
  const expireEffects = vi.fn(() => ({
    expiredEffectIds: ['effect_1'],
    durationUpdates: [],
    reasonCode: 'cadence_progressed'
  }));
  const effects: Pick<EffectStateService, 'evaluateEffectExpiry' | 'expireEffects'> = {
    evaluateEffectExpiry,
    expireEffects
  };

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

    expect(expiry.expireEffects(input).expiredEffectIds).toEqual(['effect_1']);
    expect(expireEffects).toHaveBeenCalledWith(input);
  });
});
