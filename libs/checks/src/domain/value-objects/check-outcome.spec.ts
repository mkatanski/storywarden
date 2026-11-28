import { describe, expect, it } from 'vitest';
import { InvalidCheckRequestError } from '../invalid-check-request.error';
import { CheckOutcome } from './check-outcome';

describe('CheckOutcome', () => {
  it('succeeds when the total passed, and fails when it did not', () => {
    expect(CheckOutcome.judged(true).classification).toBe('success');
    expect(CheckOutcome.judged(false).classification).toBe('failure');
  });

  it('takes success at a cost on a success when the GM asks for it', () => {
    expect(CheckOutcome.judged(true, 'success_with_cost').classification).toBe('success_with_cost');
  });

  it('refuses success at a cost on a failure', () => {
    expect(() => CheckOutcome.judged(false, 'success_with_cost')).toThrow(
      'success_with_cost is only valid on a successful resolution'
    );
    expect(() => CheckOutcome.judged(false, 'success_with_cost')).toThrow(InvalidCheckRequestError);
  });

  it('succeeds automatically, at a cost when the GM asks for one', () => {
    expect(CheckOutcome.automatic().classification).toBe('success');
    expect(CheckOutcome.automatic('success_with_cost').classification).toBe('success_with_cost');
  });

  it('equals an outcome with the same classification', () => {
    expect(CheckOutcome.automatic().equals(CheckOutcome.judged(true))).toBe(true);
    expect(CheckOutcome.automatic().equals(CheckOutcome.judged(false))).toBe(false);
  });
});
