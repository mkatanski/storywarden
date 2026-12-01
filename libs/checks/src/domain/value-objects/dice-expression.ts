import { ValueObject } from '@storywarden/shared/domain';
import { DiceNotationOutOfLimitsError } from '../dice-notation-out-of-limits.error';
import { createSeededRandom } from '../seeded-random';
import { UnsupportedDiceNotationError } from '../unsupported-dice-notation.error';

/**
 * What one roll of a dice expression shows: the seed it was rolled from, each die, the flat
 * modifier and their sum.
 */
export type DiceRoll = {
  notation: string;
  seed: number;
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
 * Refuses `value`, which `name` calls one number of `notation`, when it is outside `limit`;
 * `write` writes the value and the limit's ends as the refusal shows them.
 */
function requireWithin(
  notation: string,
  name: string,
  value: number,
  limit: DiceLimit,
  write: (value: number) => string
): void {
  if (value < limit.min || value > limit.max) {
    throw new DiceNotationOutOfLimitsError(
      notation,
      `${name} is ${write(value)}, not ${write(limit.min)} to ${write(limit.max)}`,
      DICE_LIMITS_TEXT
    );
  }
}

type DiceExpressionValue = {
  notation: string;
  count: number;
  faces: number;
  modifier: number;
};

/**
 * Dice in `<count>d<faces>` notation with an optional flat modifier (`2d6+1`), within the limits
 * above, rolled from a seed: the same seed always shows the same dice.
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
   * The dice of `notation`, or `UnsupportedDiceNotationError` when it does not read as dice
   * notation, and `DiceNotationOutOfLimitsError` when it reads but a number is outside its limit:
   * the number of dice is checked first, then the faces, then the modifier.
   */
  static parse(notation: string): DiceExpression {
    const match = /^(\d+)d(\d+)([+-]\d+)?$/.exec(notation);

    if (!match) {
      throw new UnsupportedDiceNotationError(notation);
    }

    const [, countRaw, facesRaw] = match;
    // The modifier group is optional, so it is undefined for notation such as "2d6".
    const modifierRaw = match.at(3);
    const count = Number(countRaw);
    const faces = Number(facesRaw);
    const modifier = Number(modifierRaw ?? 0);

    // The pattern reads only the shape of the notation; the limits hold the numbers it read.
    requireWithin(notation, 'the number of dice', count, DICE_COUNT_LIMIT, String);
    requireWithin(notation, 'the number of faces', faces, DICE_FACES_LIMIT, String);
    requireWithin(notation, 'the modifier', modifier, DICE_MODIFIER_LIMIT, signed);

    return new DiceExpression({ notation, count, faces, modifier });
  }

  get notation(): string {
    return this.value.notation;
  }

  /** Rolls every die from `seed`, in order, and adds the modifier. */
  roll(seed: number): DiceRoll {
    const { notation, count, faces, modifier } = this.value;
    const random = createSeededRandom(seed);
    const rolls = Array.from({ length: count }, () => Math.floor(random() * faces) + 1);

    return {
      notation,
      seed,
      rolls,
      modifier,
      total: rolls.reduce((sum, roll) => sum + roll, 0) + modifier
    };
  }
}
