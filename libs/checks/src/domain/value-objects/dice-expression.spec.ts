import { describe, expect, it } from 'vitest';
import { UnsupportedDiceNotationError } from '../unsupported-dice-notation.error';
import { DiceExpression } from './dice-expression';

describe('DiceExpression', () => {
  it('parses dice notation with an optional flat modifier', () => {
    expect(DiceExpression.parse('2d6+1').notation).toBe('2d6+1');
    expect(DiceExpression.parse('1d20').equals(DiceExpression.d20)).toBe(true);
    expect(DiceExpression.parse('2d20').equals(DiceExpression.twoD20)).toBe(true);
    expect(DiceExpression.parse('3d8-2').equals(DiceExpression.parse('3d8-2'))).toBe(true);
    expect(DiceExpression.parse('3d8-2').equals(DiceExpression.parse('3d8+2'))).toBe(false);
  });

  it('refuses any other notation, naming it', () => {
    for (const notation of ['d20', '2d', '1d20+', '1d20 + 2', '2x6', '']) {
      expect(() => DiceExpression.parse(notation)).toThrow(
        `Unsupported dice notation: ${notation}`
      );
    }

    expect(() => DiceExpression.parse('d20')).toThrow(UnsupportedDiceNotationError);
  });

  it('rolls the same dice for the same seed', () => {
    expect(DiceExpression.parse('2d6+1').roll(42)).toEqual(DiceExpression.parse('2d6+1').roll(42));
  });

  it('rolls the seeded dice in order, adds the modifier, and keeps the seed', () => {
    expect(DiceExpression.d20.roll(7)).toEqual({
      notation: '1d20',
      seed: 7,
      rolls: [13],
      modifier: 0,
      total: 13
    });
    expect(DiceExpression.twoD20.roll(7)).toEqual({
      notation: '2d20',
      seed: 7,
      rolls: [13, 12],
      modifier: 0,
      total: 25
    });
    expect(DiceExpression.parse('2d20-3').roll(7)).toEqual({
      notation: '2d20-3',
      seed: 7,
      rolls: [13, 12],
      modifier: -3,
      total: 22
    });
  });
});
