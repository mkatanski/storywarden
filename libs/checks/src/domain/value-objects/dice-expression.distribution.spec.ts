import { describe, expect, it } from 'vitest';
import { CURRENT_ROLL_ALGORITHM, ROLL_ALGORITHM, type RollAlgorithm } from '../roll-algorithm';
import { resolveRolledTotal } from '../rolled-total';
import { DiceExpression } from './dice-expression';

/**
 * The seeds every distribution below rolls, 0 to 999,999. They are fixed, so the spec gives the
 * same answer on every run. Over fewer seeds, 250,000 for one, version 1's bias passes unnoticed.
 */
const SEEDS = 1_000_000;

/**
 * The chi-square value that a fair die's counts exceed with a probability of 0.001, by the die's
 * number of faces: the 99.9th percentile of the chi-square distribution with one degree of freedom
 * fewer than the faces.
 */
const CHI_SQUARE_LIMIT: Readonly<Record<number, number>> = {
  4: 16.27,
  6: 20.52,
  8: 24.32,
  10: 27.88,
  12: 31.26,
  20: 43.82,
  100: 148.23
};

/**
 * Pearson's chi-square: how far `counts`, of each face, stray from what `shares`, each face's
 * chance, expect of their total.
 */
function chiSquare(counts: readonly number[], shares: readonly number[]): number {
  const total = counts.reduce((sum, count) => sum + count, 0);

  return counts.reduce((sum, count, face) => {
    const expected = total * (shares[face] ?? 0);
    return sum + (count - expected) ** 2 / expected;
  }, 0);
}

/** The same chance for each of `faces` faces. */
function evenShares(faces: number): number[] {
  return new Array<number>(faces).fill(1 / faces);
}

/**
 * How many times each face shows on each die of `<count>d<faces>`, rolled from every seed with
 * `algorithm`: one count of each face for each die, in the roll's order.
 */
function countFacesByDie(count: number, faces: number, algorithm: RollAlgorithm): number[][] {
  const dice = DiceExpression.parse(`${String(count)}d${String(faces)}`);
  const counts = Array.from({ length: count }, () => new Array<number>(faces).fill(0));

  for (let seed = 0; seed < SEEDS; seed++) {
    dice.roll(seed, algorithm).rolls.forEach((roll, index) => {
      counts[index][roll - 1] += 1;
    });
  }

  return counts;
}

/** How many times each face of the d20 a check keeps with `edge` shows, rolled from every seed. */
function countKeptD20(edge: { advantageCount: number; disadvantageCount: number }): number[] {
  const counts = new Array<number>(20).fill(0);

  for (let seed = 0; seed < SEEDS; seed++) {
    counts[resolveRolledTotal('rolled', seed, 0, edge).roll.naturalD20 - 1] += 1;
  }

  return counts;
}

const DICE = [4, 6, 8, 10, 12, 20, 100];

describe('the distribution of seeded dice', () => {
  it.each(DICE)('rolls every face of a d%i with the same chance, first die and second', (faces) => {
    countFacesByDie(2, faces, CURRENT_ROLL_ALGORITHM).forEach((counts, index) => {
      expect(chiSquare(counts, evenShares(faces)), `die ${String(index + 1)}`).toBeLessThan(
        CHI_SQUARE_LIMIT[faces]
      );
    });
  });

  it('keeps the higher of two d20s with advantage, and the lower with disadvantage, as fair dice do', () => {
    // The higher of two fair d20s is k with chance (2k - 1) / 400, the lower with (41 - 2k) / 400.
    const faces = Array.from({ length: 20 }, (_, index) => index + 1);
    const higher = faces.map((face) => (2 * face - 1) / 400);
    const lower = faces.map((face) => (41 - 2 * face) / 400);

    const advantage = countKeptD20({ advantageCount: 1, disadvantageCount: 0 });
    const disadvantage = countKeptD20({ advantageCount: 0, disadvantageCount: 1 });

    expect(chiSquare(advantage, higher)).toBeLessThan(CHI_SQUARE_LIMIT[20]);
    expect(chiSquare(disadvantage, lower)).toBeLessThan(CHI_SQUARE_LIMIT[20]);
  });

  it.each([8, 10, 12, 20, 100])(
    'catches the bias of version 1, kept for stored rolls, on a d%i over the same seeds',
    (faces) => {
      const [counts] = countFacesByDie(1, faces, ROLL_ALGORITHM.sine);

      expect(chiSquare(counts, evenShares(faces))).toBeGreaterThan(CHI_SQUARE_LIMIT[faces]);
    }
  );

  it('rolls unrelated dice from neighbouring seeds', () => {
    // Version 1 counted up from the seed, so the second die of a seed was the first of the next.
    // Mixed seeds share a die only by chance: once in a thousand on a d1000.
    const dice = DiceExpression.parse('2d1000');
    const neighbours = 100_000;
    let shared = 0;

    for (let seed = 0; seed < neighbours; seed++) {
      if (dice.roll(seed).rolls[1] === dice.roll(seed + 1).rolls[0]) {
        shared += 1;
      }
    }

    expect(shared).toBeLessThan(neighbours / 500);
  });
});
