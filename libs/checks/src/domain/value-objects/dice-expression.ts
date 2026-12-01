import { ValueObject } from '@storywarden/shared/domain';
import { DiceNotationOutOfLimitsError } from '../dice-notation-out-of-limits.error';
import { CURRENT_ROLL_ALGORITHM, type RollAlgorithm } from '../roll-algorithm';
import { seededDice } from '../seeded-random';
import { UnsupportedDiceNotationError } from '../unsupported-dice-notation.error';

/**
 * What one roll of a dice expression shows: each die, the flat modifier and their sum, with the
 * seed it was rolled from and the version of the algorithm that rolled it, which together roll the
 * same dice again.
 */
export type DiceRoll = {
  notation: string;
  seed: number;
  rollAlgorithm: RollAlgorithm;
  rolls: number[];
  modifier: number;
  total: number;
};

/** The smallest and the largest value one number of dice notation may take, both included. */
export type DiceLimit = { readonly min: number; readonly max: number };

/** How many dice one notation rolls. */
export const DICE_COUNT_LIMIT: DiceLimit = { min: 1, max: 100 };
/** How many faces each die has. */
export const DICE_FACES_LIMIT: DiceLimit = { min: 2, max: 1000 };
/** The flat modifier added to the dice. */
export const DICE_MODIFIER_LIMIT: DiceLimit = { min: -1000, max: 1000 };

/** A modifier as notation writes it, with its sign: -2, +0, +3. */
function signed(value: number): string {
  return value < 0 ? `${value}` : `+${value}`;
}

/**
 * The three limits in words, which the refusal of notation outside them and the description of
 * the roll tool state.
 */
export const DICE_LIMITS_TEXT =
  `${DICE_COUNT_LIMIT.min} to ${DICE_COUNT_LIMIT.max} dice, ` +
  `${DICE_FACES_LIMIT.min} to ${DICE_FACES_LIMIT.max} faces and a modifier from ` +
  `${signed(DICE_MODIFIER_LIMIT.min)} to ${signed(DICE_MODIFIER_LIMIT.max)}`;

/**
 * The number `written` reads as, one number of `notation` as it is written, or a refusal when it is
 * outside `limit`. The refusal calls the number `name` and shows it as written, so a huge one keeps
 * its digits; `write` writes the limit's ends.
 */
function readWithin(
  notation: string,
  name: string,
  written: string,
  limit: DiceLimit,
  write: (value: number) => string = String
): number {
  const value = Number(written);

  if (value < limit.min || value > limit.max) {
    throw new DiceNotationOutOfLimitsError(
      notation,
      `${name} is ${written}, not ${write(limit.min)} to ${write(limit.max)}`,
      DICE_LIMITS_TEXT
    );
  }

  return value;
}

/**
 * Dice notation: the number of dice, `d`, the number of faces, and an optional modifier, its sign
 * and digits. Spaces (any whitespace) may stand around the sign and around the whole notation, as
 * the compendium writes `1d6 + 2`, and nowhere else.
 */
const DICE_NOTATION = /^\s*(\d+)d(\d+)(?:\s*([+-])\s*(\d+))?\s*$/;

type DiceExpressionValue = {
  notation: string;
  count: number;
  faces: number;
  modifier: number;
};

/**
 * Dice in `<count>d<faces>` notation with an optional flat modifier (`2d6+1`, or `2d6 + 1`), within
 * the limits above, rolled from a seed: the same seed and roll algorithm always show the same dice.
 * It keeps the notation without spaces, so a roll reads the same however it was written.
 */
export class DiceExpression extends ValueObject<DiceExpressionValue> {
  /** One twenty-sided die, as a normal check rolls it. */
  static readonly d20 = DiceExpression.parse('1d20');
  /** Two twenty-sided dice, as a check with advantage or disadvantage rolls them. */
  static readonly twoD20 = DiceExpression.parse('2d20');

  private constructor(value: DiceExpressionValue) {
    super(value);
  }

  /**
   * The dice of `written`, or `UnsupportedDiceNotationError`, which names it as written, when it
   * does not read as dice notation, and `DiceNotationOutOfLimitsError`, which names it without
   * spaces, when it reads but a number is outside its limit: the number of dice is checked first,
   * then the faces, then the modifier.
   */
  static parse(written: string): DiceExpression {
    const match = DICE_NOTATION.exec(written);

    if (!match) {
      throw new UnsupportedDiceNotationError(written);
    }

    const [, countDigits, facesDigits] = match;
    // The modifier is optional, so its sign and digits are undefined for notation such as "2d6".
    const sign = match.at(3);
    const modifierWritten = sign === undefined ? undefined : sign + match[4];
    const notation = `${countDigits}d${facesDigits}${modifierWritten ?? ''}`;

    // The pattern reads only the shape of the notation; the limits hold the numbers it read.
    const count = readWithin(notation, 'the number of dice', countDigits, DICE_COUNT_LIMIT);
    const faces = readWithin(notation, 'the number of faces', facesDigits, DICE_FACES_LIMIT);
    const modifier =
      modifierWritten === undefined
        ? 0
        : readWithin(notation, 'the modifier', modifierWritten, DICE_MODIFIER_LIMIT, signed);

    return new DiceExpression({ notation, count, faces, modifier });
  }

  get notation(): string {
    return this.value.notation;
  }

  /**
   * Rolls every die from `seed` with `algorithm`, in order, and adds the modifier. The roll keeps
   * the seed and the algorithm's version. Every new roll uses the current algorithm; an older one
   * only reproduces a stored roll.
   */
  roll(seed: number, algorithm: RollAlgorithm = CURRENT_ROLL_ALGORITHM): DiceRoll {
    const { notation, count, faces, modifier } = this.value;
    const dice = seededDice(seed, algorithm);
    const rolls = Array.from({ length: count }, () => dice(faces));

    return {
      notation,
      seed,
      rollAlgorithm: algorithm,
      rolls,
      modifier,
      total: rolls.reduce((sum, roll) => sum + roll, 0) + modifier
    };
  }
}
