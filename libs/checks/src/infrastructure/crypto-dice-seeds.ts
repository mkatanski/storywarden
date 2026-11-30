import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DiceSeeds } from '../application/ports/dice-seeds.port';

/** One past the largest seed: a seed is a non-negative 31-bit integer, exact in JSON and SQLite. */
export const DICE_SEED_LIMIT = 2 ** 31;

/** Seeds from Node's cryptographically secure random source, each one drawn on its own. */
@Injectable()
export class CryptoDiceSeeds extends DiceSeeds {
  override next(): number {
    return randomInt(DICE_SEED_LIMIT);
  }
}
