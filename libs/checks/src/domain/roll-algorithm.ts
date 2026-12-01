/**
 * The algorithms that turn a roll's seed into its dice, by name, each with its version. A roll keeps
 * its algorithm's version as `rollAlgorithm`, next to its seed: the two roll the same dice again.
 * A stored roll without `rollAlgorithm` was rolled by version 1, before the field existed.
 */
export const ROLL_ALGORITHM = {
  /**
   * Version 1: the fraction of 10000 × sin(n), counting up from the seed. It favours the lowest
   * and the highest face, so no new roll uses it; it stays to reproduce the rolls stored with it.
   */
  sine: 1,
  /** Version 2: splitmix32 from a mixed seed, every face with the same chance. */
  splitmix32: 2
} as const;

/** The version of a roll algorithm, as a roll stores it. */
export type RollAlgorithm = (typeof ROLL_ALGORITHM)[keyof typeof ROLL_ALGORITHM];

/** The algorithm every new roll uses. */
export const CURRENT_ROLL_ALGORITHM: RollAlgorithm = ROLL_ALGORITHM.splitmix32;
