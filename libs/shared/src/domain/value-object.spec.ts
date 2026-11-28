import { describe, expect, it } from 'vitest';
import { ValueObject } from './value-object';

class DiceExpression extends ValueObject<{ count: number; sides: number; tags: string[] }> {
  constructor(count: number, sides: number, tags: string[] = []) {
    if (count < 1) {
      throw new Error('A dice expression rolls at least one die');
    }

    super({ count, sides, tags });
  }

  get count(): number {
    return this.value.count;
  }
}

class Range extends ValueObject<{ low: DiceExpression; high: DiceExpression }> {
  constructor(low: DiceExpression, high: DiceExpression) {
    super({ low, high });
  }
}

class Version extends ValueObject<number> {}

class OtherVersion extends ValueObject<number> {}

describe('ValueObject', () => {
  it('equals another instance of its class with an equal value', () => {
    expect(new DiceExpression(2, 6, ['fire']).equals(new DiceExpression(2, 6, ['fire']))).toBe(
      true
    );
    expect(new Version(3).equals(new Version(3))).toBe(true);
  });

  it('differs from an instance with another value', () => {
    expect(new DiceExpression(2, 6).equals(new DiceExpression(2, 8))).toBe(false);
    expect(new DiceExpression(2, 6, ['fire']).equals(new DiceExpression(2, 6, ['cold']))).toBe(
      false
    );
    expect(new DiceExpression(2, 6, ['fire']).equals(new DiceExpression(2, 6))).toBe(false);
  });

  it('differs from an instance of another class with the same value', () => {
    expect(new Version(3).equals(new OtherVersion(3))).toBe(false);
  });

  it('compares the value objects it holds by their values', () => {
    const range = new Range(new DiceExpression(1, 4), new DiceExpression(1, 8));

    expect(range.equals(new Range(new DiceExpression(1, 4), new DiceExpression(1, 8)))).toBe(true);
    expect(range.equals(new Range(new DiceExpression(1, 4), new DiceExpression(1, 10)))).toBe(
      false
    );
  });

  it('validates in its constructor and exposes read-only accessors', () => {
    expect(() => new DiceExpression(0, 6)).toThrow('A dice expression rolls at least one die');
    expect(new DiceExpression(3, 6).count).toBe(3);
  });
});
