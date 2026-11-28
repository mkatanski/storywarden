import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { RecoveryDefinition } from '../character-state.types';
import { RecoveryNotApplicableError } from '../recovery-not-applicable.error';
import { RecoveryContext } from './recovery-context';

const breather: RecoveryDefinition = {
  id: 'breather',
  requirements: { minimumElapsed: { unit: 'minute', amount: 10 }, interruptionsInvalidate: true },
  resourceChanges: [],
  effectChanges: []
};

const tenMinutes = { elapsed: { unit: 'minute', amount: 10 }, interrupted: false };

describe('RecoveryContext', () => {
  it('meets requirements in the same unit, at least the minimum, without an interruption', () => {
    expect(() => {
      RecoveryContext.parse(tenMinutes).assertMeets(breather);
    }).not.toThrow();
    expect(() => {
      RecoveryContext.parse({
        ...tenMinutes,
        elapsed: { unit: ' minute ', amount: 30 }
      }).assertMeets(breather);
    }).not.toThrow();
  });

  it('refuses a context of the wrong shape', () => {
    for (const input of [{}, { elapsed: { unit: 'minute', amount: 0 }, interrupted: false }]) {
      expect(() => RecoveryContext.parse(input)).toThrow(RecoveryNotApplicableError);
      expect(() => RecoveryContext.parse(input)).toThrow('Invalid recovery context');
    }
  });

  it('refuses another unit, too little time, and an interruption that invalidates it, in that order', () => {
    expect(() => {
      RecoveryContext.parse({
        elapsed: { unit: 'hour', amount: 1 },
        interrupted: true
      }).assertMeets(breather);
    }).toThrow('Recovery unit mismatch for breather');
    expect(() => {
      RecoveryContext.parse({
        elapsed: { unit: 'minute', amount: 9 },
        interrupted: true
      }).assertMeets(breather);
    }).toThrow('Recovery minimum elapsed time not met for breather');
    expect(() => {
      RecoveryContext.parse({ ...tenMinutes, interrupted: true }).assertMeets(breather);
    }).toThrow('Recovery interrupted: breather');
    expect(() => {
      RecoveryContext.parse({ ...tenMinutes, interrupted: true }).assertMeets({
        ...breather,
        requirements: { ...breather.requirements, interruptionsInvalidate: false }
      });
    }).not.toThrow();
  });
});
