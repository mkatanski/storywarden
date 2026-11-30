import { DiceSeeds } from '../application/ports/dice-seeds.port';

/**
 * The dice seeds of a spec: `seeds` in order, starting again after the last, so `[7]` draws 7 for
 * every roll and `[11, 7]` draws 11, then 7, then 11. A roll with no seed to draw fails, so a spec
 * that names none cannot roll by accident.
 */
export class FixedDiceSeeds extends DiceSeeds {
  private drawn = 0;

  constructor(private readonly seeds: readonly number[]) {
    super();
  }

  override next(): number {
    const seed = this.seeds.at(this.drawn % this.seeds.length);

    if (seed === undefined) {
      throw new Error('No dice seed to draw: name the seeds of the rolls');
    }

    this.drawn += 1;
    return seed;
  }
}
