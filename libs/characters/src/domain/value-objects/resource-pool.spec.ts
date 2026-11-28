import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { InvalidResourceChangeError } from '../invalid-resource-change.error';
import { ResourceAmount } from './resource-amount';
import { ResourcePool } from './resource-pool';

describe('ResourceAmount', () => {
  it('takes a positive whole amount', () => {
    expect(ResourceAmount.of(3).amount).toBe(3);
  });

  it.each([0, -1, 1.5, Number.NaN])('refuses %s', (amount) => {
    expect(() => ResourceAmount.of(amount)).toThrow('amount must be a positive integer');
    expect(() => ResourceAmount.of(amount)).toThrow(InvalidResourceChangeError);
  });
});

describe('ResourcePool', () => {
  const pool = ResourcePool.of(4, 6);

  it('reports its values and what a restore to the maximum adds', () => {
    expect(pool.toData()).toEqual({ currentValue: 4, maxValue: 6 });
    expect(pool.missing).toBe(2);
  });

  it('spends what it holds, and refuses to spend more, naming the resource', () => {
    expect(pool.spend(ResourceAmount.of(4), 'stamina').toData()).toEqual({
      currentValue: 0,
      maxValue: 6
    });
    expect(() => pool.spend(ResourceAmount.of(5), 'stamina')).toThrow(
      'Cannot spend 5 from stamina; current value is 4'
    );
  });

  it('restores at most up to its maximum', () => {
    expect(pool.restore(ResourceAmount.of(1)).currentValue).toBe(5);
    expect(pool.restore(ResourceAmount.of(10)).currentValue).toBe(6);
  });

  it('sets a whole value between zero and its maximum, and refuses any other', () => {
    expect(pool.setTo(0).currentValue).toBe(0);
    expect(pool.setTo(6).currentValue).toBe(6);

    for (const value of [-1, 7, 2.5]) {
      expect(() => pool.setTo(value)).toThrow('value must be between 0 and 6');
    }
  });

  it('leaves the pool it changed as it was', () => {
    pool.spend(ResourceAmount.of(1), 'stamina');

    expect(pool.equals(ResourcePool.of(4, 6))).toBe(true);
  });
});
