import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { EffectDuration } from './effect-duration';
import { ExpiryTargets } from './expiry-targets';

const oneRound = { kind: 'step_count', counter: 'round', remaining: 1 } as const;

describe('ExpiryTargets', () => {
  it('trims the ids and names each effect to end once, in the order first named', () => {
    const targets = ExpiryTargets.of({
      effectStateIds: [' fx_2 ', 'fx_1', 'fx_2'],
      durationUpdates: [{ effectStateId: ' fx_3 ', duration: oneRound }]
    });

    expect(targets.effectStateIds).toEqual(['fx_2', 'fx_1']);
    expect(targets.durationUpdates).toEqual([
      { effectStateId: 'fx_3', duration: EffectDuration.parse(oneRound) }
    ]);
  });

  it('checks the ids, then the duplicate updates, then the overlap, then the durations', () => {
    expect(() =>
      ExpiryTargets.of({
        effectStateIds: ['fx_1'],
        durationUpdates: [{ effectStateId: '  ', duration: oneRound }]
      })
    ).toThrow('Invalid effect state id');
    expect(() =>
      ExpiryTargets.of({
        effectStateIds: ['fx_1'],
        durationUpdates: [
          { effectStateId: 'fx_1', duration: oneRound },
          { effectStateId: ' fx_1 ', duration: { ...oneRound, remaining: 0 } }
        ]
      })
    ).toThrow('Duplicate duration update for effect state fx_1');
    expect(() =>
      ExpiryTargets.of({
        effectStateIds: ['fx_1'],
        durationUpdates: [{ effectStateId: 'fx_1', duration: { ...oneRound, remaining: 0 } }]
      })
    ).toThrow('Effect state fx_1 cannot be both expired and duration-updated');
    expect(() =>
      ExpiryTargets.of({
        effectStateIds: [],
        durationUpdates: [{ effectStateId: 'fx_1', duration: { ...oneRound, remaining: 0 } }]
      })
    ).toThrow('Invalid runtime duration');
  });
});
