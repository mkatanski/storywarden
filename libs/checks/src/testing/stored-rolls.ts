import { z } from 'zod';
import { CURRENT_ROLL_ALGORITHM } from '../domain/roll-algorithm';

const shownResolution = z.looseObject({ rolls: z.array(z.looseObject({})) });
const shownDiceRoll = z.looseObject({ seed: z.number(), rolls: z.array(z.number()) });

/**
 * What the event log stores as `resolution_resolved` of a result a resolve tool returned: the
 * result, each roll with the version of the algorithm that rolled it, which the tools leave out.
 * The engine rolls with the current version.
 */
export function storedResolution(shown: unknown) {
  const result = shownResolution.parse(shown);

  return {
    ...result,
    rolls: result.rolls.map((roll) => ({ ...roll, rollAlgorithm: CURRENT_ROLL_ALGORITHM }))
  };
}

/**
 * What the event log stores as `dice_rolled` of a roll `roll_dice` returned: the roll with the
 * version of the algorithm that rolled it, which the tool leaves out.
 */
export function storedDiceRoll(shown: unknown) {
  return { ...shownDiceRoll.parse(shown), rollAlgorithm: CURRENT_ROLL_ALGORITHM };
}
