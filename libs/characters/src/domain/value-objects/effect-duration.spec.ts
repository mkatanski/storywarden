import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { InvalidEffectDurationError } from '../invalid-effect-duration.error';
import { EffectDuration } from './effect-duration';
import { ExpiryContext } from './expiry-context';

const minutes = (remaining: number) =>
  EffectDuration.parse({ kind: 'elapsed_time', unit: 'minute', remaining });
const rounds = (remaining: number) =>
  EffectDuration.parse({ kind: 'step_count', counter: 'round', remaining });

describe('EffectDuration', () => {
  it('starts from its definition', () => {
    expect(EffectDuration.start({ kind: 'indefinite' }).toData()).toEqual({ kind: 'indefinite' });
    expect(
      EffectDuration.start({ kind: 'elapsed_time', unit: 'minute', amount: 2 }).toData()
    ).toEqual({
      kind: 'elapsed_time',
      unit: 'minute',
      remaining: 2
    });
    expect(
      EffectDuration.start({ kind: 'step_count', counter: 'round', amount: 3 }).toData()
    ).toEqual({
      kind: 'step_count',
      counter: 'round',
      remaining: 3
    });
    expect(
      EffectDuration.start({ kind: 'until_recovery', recoveryId: 'short_rest' }).toData()
    ).toEqual({ kind: 'until_recovery', recoveryId: 'short_rest' });
  });

  it('parses a duration, trimmed, and writes its keys in a fixed order', () => {
    expect(
      JSON.stringify(
        EffectDuration.parse({ remaining: 1, unit: ' minute ', kind: 'elapsed_time' }).toData()
      )
    ).toBe('{"kind":"elapsed_time","unit":"minute","remaining":1}');
  });

  it.each([
    { kind: 'elapsed_time', unit: 'minute', remaining: 0 },
    { kind: 'step_count', counter: '  ', remaining: 1 },
    { kind: 'until_recovery' },
    { kind: 'indefinite', remaining: 1 },
    'indefinite'
  ])('refuses %j', (input) => {
    expect(() => EffectDuration.parse(input)).toThrow(InvalidEffectDurationError);
    expect(() => EffectDuration.parse(input)).toThrow('Invalid runtime duration');
  });

  it('refuses stored text that is no JSON as it refuses a malformed duration', () => {
    expect(EffectDuration.parseJson('{"kind":"indefinite"}').toData()).toEqual({
      kind: 'indefinite'
    });
    expect(() => EffectDuration.parseJson('{not json')).toThrow('Invalid runtime duration');
  });

  it('counts time and steps down in their own unit or counter, and expires when nothing remains', () => {
    const fiveMinutes = ExpiryContext.parse({ kind: 'elapsed_time', unit: 'minute', amount: 5 });

    expect(minutes(6).countDown(fiveMinutes)).toEqual({
      outcome: 'counted_down',
      duration: minutes(1)
    });
    expect(minutes(5).countDown(fiveMinutes)).toEqual({ outcome: 'expired' });
    expect(rounds(5).countDown(fiveMinutes)).toEqual({ outcome: 'unaffected' });
    expect(
      rounds(2).countDown(
        ExpiryContext.parse({ kind: 'step_advanced', counter: 'round', amount: 1 })
      )
    ).toEqual({ outcome: 'counted_down', duration: rounds(1) });
    expect(
      minutes(2).countDown(ExpiryContext.parse({ kind: 'elapsed_time', unit: 'hour', amount: 1 }))
    ).toEqual({ outcome: 'unaffected' });
  });

  it('ends at once when its recovery completes, and never otherwise', () => {
    const shortRest = ExpiryContext.parse({ kind: 'recovery_completed', recoveryId: 'short_rest' });
    const untilShortRest = EffectDuration.start({
      kind: 'until_recovery',
      recoveryId: 'short_rest'
    });

    expect(untilShortRest.countDown(shortRest)).toEqual({ outcome: 'expired' });
    expect(
      untilShortRest.countDown(
        ExpiryContext.parse({ kind: 'recovery_completed', recoveryId: 'long_rest' })
      )
    ).toEqual({ outcome: 'unaffected' });
    expect(EffectDuration.start({ kind: 'indefinite' }).countDown(shortRest)).toEqual({
      outcome: 'unaffected'
    });
  });

  it('accepts an update that keeps what its definition runs on and shrinks', () => {
    const definition = { kind: 'step_count', counter: 'round', amount: 10 } as const;

    expect(rounds(10).acceptsUpdate(definition, rounds(9))).toBe(true);
    expect(rounds(10).acceptsUpdate(definition, rounds(10))).toBe(false);
    expect(rounds(10).acceptsUpdate(definition, rounds(11))).toBe(false);
    expect(
      rounds(10).acceptsUpdate(
        definition,
        EffectDuration.parse({ kind: 'step_count', counter: 'scene', remaining: 1 })
      )
    ).toBe(false);
    expect(rounds(10).acceptsUpdate(definition, minutes(1))).toBe(false);
  });

  it('accepts no update of an indefinite effect, and only its own recovery for one that waits for it', () => {
    const shortRest = EffectDuration.start({ kind: 'until_recovery', recoveryId: 'short_rest' });
    const untilShortRest = { kind: 'until_recovery', recoveryId: 'short_rest' } as const;

    expect(
      EffectDuration.start({ kind: 'indefinite' }).acceptsUpdate({ kind: 'indefinite' }, minutes(1))
    ).toBe(false);
    expect(shortRest.acceptsUpdate(untilShortRest, shortRest)).toBe(true);
    expect(
      shortRest.acceptsUpdate(
        untilShortRest,
        EffectDuration.start({ kind: 'until_recovery', recoveryId: 'long_rest' })
      )
    ).toBe(false);
  });
});
