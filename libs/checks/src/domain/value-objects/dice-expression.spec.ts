import { describe, expect, it } from 'vitest';
import { DiceNotationOutOfLimitsError } from '../dice-notation-out-of-limits.error';
import { ROLL_ALGORITHM } from '../roll-algorithm';
import { UnsupportedDiceNotationError } from '../unsupported-dice-notation.error';
import {
  DICE_COUNT_LIMIT,
  DICE_FACES_LIMIT,
  DICE_LIMITS_TEXT,
  DICE_MODIFIER_LIMIT,
  DiceExpression
} from './dice-expression';

describe('DiceExpression', () => {
  it('parses dice notation with an optional flat modifier', () => {
    expect(DiceExpression.parse('2d6+1').notation).toBe('2d6+1');
    expect(DiceExpression.parse('1d20').equals(DiceExpression.d20)).toBe(true);
    expect(DiceExpression.parse('2d20').equals(DiceExpression.twoD20)).toBe(true);
    expect(DiceExpression.parse('3d8-2').equals(DiceExpression.parse('3d8-2'))).toBe(true);
    expect(DiceExpression.parse('3d8-2').equals(DiceExpression.parse('3d8+2'))).toBe(false);
  });

  it.each([
    ['1d6 + 2', '1d6+2'],
    ['1d6 +2', '1d6+2'],
    ['1d6+ 2', '1d6+2'],
    ['2d8  -  1', '2d8-1'],
    [' 1d6+2', '1d6+2'],
    ['1d6+2  ', '1d6+2'],
    [' 1d20 ', '1d20'],
    ['\t1d6\t+\t2\n', '1d6+2']
  ])(
    'reads %j, with spaces around the sign or the notation, as %s, written without them',
    (written, notation) => {
      const dice = DiceExpression.parse(written);

      expect(dice.notation).toBe(notation);
      expect(dice.equals(DiceExpression.parse(notation))).toBe(true);
      expect(dice.roll(7)).toEqual(DiceExpression.parse(notation).roll(7));
    }
  );

  it('refuses any other notation, naming it as written', () => {
    for (const notation of [
      'd20',
      '2d',
      '1d20+',
      '1d20 +',
      '1 d20',
      '1d 20',
      '1 0d6',
      '1d2 0',
      '1d6 + + 2',
      '1d6 + 2 0',
      '1D20',
      '1d6+1d4',
      '2x6',
      '',
      ' '
    ]) {
      expect(() => DiceExpression.parse(notation)).toThrow(
        `Unsupported dice notation: ${notation}`
      );
    }

    expect(() => DiceExpression.parse('d20')).toThrow(UnsupportedDiceNotationError);
  });

  it('takes 1 to 100 dice, 2 to 1000 faces and a modifier from -1000 to +1000', () => {
    expect(DICE_COUNT_LIMIT).toEqual({ min: 1, max: 100 });
    expect(DICE_FACES_LIMIT).toEqual({ min: 2, max: 1000 });
    expect(DICE_MODIFIER_LIMIT).toEqual({ min: -1000, max: 1000 });
    expect(DICE_LIMITS_TEXT).toBe(
      '1 to 100 dice, 2 to 1000 faces and a modifier from -1000 to +1000'
    );
  });

  it.each([
    ['1d2', 1, 2, 0],
    ['100d1000', 100, 1000, 0],
    ['1d6+1000', 1, 6, 1000],
    ['1d6-1000', 1, 6, -1000]
  ])('rolls %s, at a limit', (notation, count, faces, modifier) => {
    const roll = DiceExpression.parse(notation).roll(7);

    expect(roll.notation).toBe(notation);
    expect(roll.rolls).toHaveLength(count);
    expect(roll.rolls.every((die) => Number.isInteger(die) && die >= 1 && die <= faces)).toBe(true);
    expect(roll.modifier).toBe(modifier);
    expect(roll.total).toBe(roll.rolls.reduce((sum, die) => sum + die, modifier));
  });

  it.each([
    ['0d6', 'the number of dice is 0, not 1 to 100'],
    ['101d6', 'the number of dice is 101, not 1 to 100'],
    ['1000000000d6', 'the number of dice is 1000000000, not 1 to 100'],
    ['1d0', 'the number of faces is 0, not 2 to 1000'],
    ['1d1', 'the number of faces is 1, not 2 to 1000'],
    ['1d1001', 'the number of faces is 1001, not 2 to 1000'],
    ['1d6+1001', 'the modifier is +1001, not -1000 to +1000'],
    ['1d6-1001', 'the modifier is -1001, not -1000 to +1000'],
    ['1d6+99999999999999999999', 'the modifier is +99999999999999999999, not -1000 to +1000'],
    [
      '1000000000000000000000000d6',
      'the number of dice is 1000000000000000000000000, not 1 to 100'
    ],
    [
      '1d1000000000000000000000000',
      'the number of faces is 1000000000000000000000000, not 2 to 1000'
    ],
    [
      '1d6-1000000000000000000000000',
      'the modifier is -1000000000000000000000000, not -1000 to +1000'
    ],
    ['000d6', 'the number of dice is 000, not 1 to 100']
  ])('refuses %s, naming the limit it breaks and all three limits', (notation, broken) => {
    expect(() => DiceExpression.parse(notation)).toThrow(DiceNotationOutOfLimitsError);
    expect(() => DiceExpression.parse(notation)).toThrow(
      `Dice notation ${notation} is out of limits: ${broken}. Use 1 to 100 dice, 2 to 1000 ` +
        'faces and a modifier from -1000 to +1000.'
    );
  });

  it('checks the limits on the notation without spaces, and names it so in the refusal', () => {
    expect(DiceExpression.parse(' 100d1000 - 1000 ').notation).toBe('100d1000-1000');

    for (const [written, broken] of [
      ['101d6 + 2', 'the number of dice is 101, not 1 to 100'],
      ['1d6 + 1001', 'the modifier is +1001, not -1000 to +1000'],
      [' 1d6 - 1001 ', 'the modifier is -1001, not -1000 to +1000']
    ]) {
      expect(() => DiceExpression.parse(written)).toThrow(DiceNotationOutOfLimitsError);
      expect(() => DiceExpression.parse(written)).toThrow(
        `Dice notation ${written.replaceAll(' ', '')} is out of limits: ${broken}. Use 1 to ` +
          '100 dice, 2 to 1000 faces and a modifier from -1000 to +1000.'
      );
    }
  });

  it('names the number of dice first when several numbers break their limits', () => {
    expect(() => DiceExpression.parse('0d1+1001')).toThrow(
      'Dice notation 0d1+1001 is out of limits: the number of dice is 0, not 1 to 100.'
    );
  });

  it('rolls the same dice for the same seed', () => {
    expect(DiceExpression.parse('2d6+1').roll(42)).toEqual(DiceExpression.parse('2d6+1').roll(42));
  });

  it('rolls the seeded dice in order, adds the modifier, and keeps the seed and the algorithm', () => {
    expect(DiceExpression.d20.roll(7)).toEqual({
      notation: '1d20',
      seed: 7,
      rollAlgorithm: 2,
      rolls: [6],
      modifier: 0,
      total: 6
    });
    expect(DiceExpression.twoD20.roll(7)).toEqual({
      notation: '2d20',
      seed: 7,
      rollAlgorithm: 2,
      rolls: [6, 5],
      modifier: 0,
      total: 11
    });
    expect(DiceExpression.parse('2d20-3').roll(7)).toEqual({
      notation: '2d20-3',
      seed: 7,
      rollAlgorithm: 2,
      rolls: [6, 5],
      modifier: -3,
      total: 8
    });
  });

  it('rolls every new roll with version 2, splitmix32', () => {
    expect(DiceExpression.parse('3d6').roll(7)).toEqual(
      DiceExpression.parse('3d6').roll(7, ROLL_ALGORITHM.splitmix32)
    );
    expect(DiceExpression.parse('3d6').roll(7).rollAlgorithm).toBe(ROLL_ALGORITHM.splitmix32);
  });

  it('reproduces a roll stored before version 2 from its seed and version 1', () => {
    // What seed 7 rolled before version 2, which a stored roll without `rollAlgorithm` shows.
    expect(DiceExpression.d20.roll(7, ROLL_ALGORITHM.sine)).toEqual({
      notation: '1d20',
      seed: 7,
      rollAlgorithm: 1,
      rolls: [13],
      modifier: 0,
      total: 13
    });
    expect(DiceExpression.parse('2d20-3').roll(7, ROLL_ALGORITHM.sine)).toMatchObject({
      rolls: [13, 12],
      total: 22
    });
    expect(DiceExpression.parse('2d6+1').roll(42, ROLL_ALGORITHM.sine)).toMatchObject({
      rolls: [3, 5],
      total: 9
    });
  });

  it('mixes the seed, so the second die of a seed is not the first die of the next', () => {
    expect(DiceExpression.twoD20.roll(7).rolls).toEqual([6, 5]);
    expect(DiceExpression.d20.roll(8).rolls).toEqual([3]);
    // Version 1 counted up from the seed: seed 7 rolled 13 and 12, and seed 8 rolled 12.
    expect(DiceExpression.twoD20.roll(7, ROLL_ALGORITHM.sine).rolls).toEqual([13, 12]);
    expect(DiceExpression.d20.roll(8, ROLL_ALGORITHM.sine).rolls).toEqual([12]);
  });
});
