import { ROLL_ALGORITHM, type RollAlgorithm } from './roll-algorithm';

/**
 * The dice of one seed, one after another: each call rolls the next die, of `faces` faces, and
 * shows 1 to `faces`.
 */
export type SeededDice = (faces: number) => number;

/**
 * Version 1: the fraction of 10000 × sin(n), with n counting up from the seed. The sine of a whole
 * number is most often close to -1 or 1, so the lowest and the highest face come up too often, and
 * the second die of a seed is the first die of the next seed. It rolls nothing new: it stays to
 * reproduce the rolls stored with it. `Math.sin` is left to the engine by ECMAScript.
 */
function sineDice(seed: number): SeededDice {
  let value = seed + 98;

  return (faces) => {
    const x = Math.sin(value++) * 10000;
    return Math.floor((x - Math.floor(x)) * faces) + 1;
  };
}

/** How many values a 32-bit draw takes: 2^32. */
const UINT32_VALUES = 2 ** 32;

/** What splitmix32 adds to its state for each draw: odd, so the state runs through every value. */
const GOLDEN_GAMMA = 0x9e3779b9;

/**
 * Mixes a 32-bit value into another, one to one, with two rounds of xor-shift and multiply (the
 * low-bias constants of Chris Wellons' hash prospector). It runs on `Math.imul` and integer shifts,
 * so every engine gives the same value.
 */
function mix32(value: number): number {
  const once = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
  const twice = Math.imul(once ^ (once >>> 15), 0x735a2d97);

  return (twice ^ (twice >>> 15)) >>> 0;
}

/**
 * Version 2: splitmix32. The seed is mixed before the first draw, so nearby seeds roll unrelated
 * dice; each draw adds the golden gamma to the state and mixes it. A die keeps a draw below the
 * largest multiple of its faces that fits in 32 bits and draws again above it, so every face has
 * the same chance.
 */
function splitmix32Dice(seed: number): SeededDice {
  let state = mix32(seed);
  const draw = () => {
    state = (state + GOLDEN_GAMMA) >>> 0;
    return mix32(state);
  };

  return (faces) => {
    const fair = UINT32_VALUES - (UINT32_VALUES % faces);
    let value = draw();

    while (value >= fair) {
      value = draw();
    }

    return (value % faces) + 1;
  };
}

const DICE_BY_ALGORITHM: Readonly<Record<RollAlgorithm, (seed: number) => SeededDice>> = {
  [ROLL_ALGORITHM.sine]: sineDice,
  [ROLL_ALGORITHM.splitmix32]: splitmix32Dice
};

/**
 * The dice `algorithm` rolls from `seed`. The same seed and algorithm always roll the same dice,
 * on every engine for version 2.
 */
export function seededDice(seed: number, algorithm: RollAlgorithm): SeededDice {
  return DICE_BY_ALGORITHM[algorithm](seed);
}
