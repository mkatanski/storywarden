import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { InvalidReasonCodeError } from '../invalid-reason-code.error';
import { ReasonCode } from './reason-code';

describe('ReasonCode', () => {
  it('trims the code', () => {
    expect(ReasonCode.of('  second_wind ').code).toBe('second_wind');
  });

  it.each(['', '   ', undefined, 7])('refuses %j', (input) => {
    expect(() => ReasonCode.of(input)).toThrow(InvalidReasonCodeError);
    expect(() => ReasonCode.of(input)).toThrow('reasonCode must be a non-empty string');
  });
});
