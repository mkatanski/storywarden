import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { InvalidEffectRequestError } from '../invalid-effect-request.error';
import { ExpiryContext } from './expiry-context';

describe('ExpiryContext', () => {
  it('takes time, steps of a counter or a completed recovery, trimmed', () => {
    expect(
      ExpiryContext.parse({ kind: 'elapsed_time', unit: ' minute ', amount: 2 }).context
    ).toEqual({
      kind: 'elapsed_time',
      unit: 'minute',
      amount: 2
    });
    expect(
      ExpiryContext.parse({ kind: 'step_advanced', counter: 'round', amount: 1 }).context
    ).toEqual({
      kind: 'step_advanced',
      counter: 'round',
      amount: 1
    });
    expect(
      ExpiryContext.parse({ kind: 'recovery_completed', recoveryId: 'short_rest' }).context
    ).toEqual({
      kind: 'recovery_completed',
      recoveryId: 'short_rest'
    });
  });

  it.each([
    { kind: 'elapsed_time', unit: 'minute', amount: 0 },
    { kind: 'step_advanced', counter: 'round', amount: Number.NaN },
    { kind: 'elapsed_time', unit: '   ', amount: 1 },
    { kind: 'recovery_completed', recoveryId: '   ' },
    { kind: 'recovery_completed', recoveryId: 'short_rest', amount: 1 }
  ])('refuses %j', (input) => {
    expect(() => ExpiryContext.parse(input)).toThrow(InvalidEffectRequestError);
    expect(() => ExpiryContext.parse(input)).toThrow('Invalid effect expiry context');
  });
});
