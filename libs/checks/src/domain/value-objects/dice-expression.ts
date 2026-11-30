import { ValueObject } from '@storywarden/shared/domain';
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

type DiceExpressionValue = {
  notation: string;
  count: number;
  faces: number;
  modifier: number;
};

/**
 * Dice in `<count>d<faces>` notation with an optional flat modifier (`2d6+1`), rolled from a seed:
 * the same seed always shows the same dice.
 */
export class DiceExpression extends ValueObject<DiceExpressionValue> {
  /** One twenty-sided die, as a normal check rolls it. */
  static readonly d20 = DiceExpression.parse('1d20');
  /** Two twenty-sided dice, as a check with advantage or disadvantage rolls them. */
  static readonly twoD20 = DiceExpression.parse('2d20');

  private constructor(value: DiceExpressionValue) {
    super(value);
  }

  static parse(notation: string): DiceExpression {
    const match = /^(\d+)d(\d+)([+-]\d+)?$/.exec(notation);

    if (!match) {
      throw new UnsupportedDiceNotationError(notation);
    }

    const [, countRaw, facesRaw] = match;
    // The modifier group is optional, so it is undefined for notation such as "2d6".
    const modifierRaw = match.at(3);

    return new DiceExpression({
      notation,
      count: Number(countRaw),
      faces: Number(facesRaw),
      modifier: Number(modifierRaw ?? 0)
    });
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
