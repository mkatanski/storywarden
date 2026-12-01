/**
 * Where the seed of every roll comes from. The engine draws each seed here, never from a request,
 * so no caller, the GM's model included, picks what the dice show. A roll keeps the seed it drew
 * and the version of the algorithm that rolled it, and the two roll the same dice again.
 */
export abstract class DiceSeeds {
  /** The seed of the next roll. */
  abstract next(): number;
}
