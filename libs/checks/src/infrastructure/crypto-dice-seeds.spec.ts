import { describe, expect, it } from 'vitest';
import { CryptoDiceSeeds, DICE_SEED_LIMIT } from './crypto-dice-seeds';

describe('CryptoDiceSeeds', () => {
  it('draws non-negative integers below the seed limit', () => {
    const seeds = new CryptoDiceSeeds();

    for (let draw = 0; draw < 1000; draw += 1) {
      const seed = seeds.next();

      expect(Number.isSafeInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(DICE_SEED_LIMIT);
    }
  });

  it('draws each seed on its own, so draws do not repeat a pattern', () => {
    const seeds = new CryptoDiceSeeds();
    const drawn = Array.from({ length: 1000 }, () => seeds.next());

    // A thousand draws from 2^31 values repeat one with a chance of about 1 in 4300.
    expect(new Set(drawn).size).toBeGreaterThan(990);
  });
});
