import { createSeededRandom } from './random.js';

export function rollDice(notation: string, seed: number) {
  const match = /^(\d+)d(\d+)([+-]\d+)?$/.exec(notation);

  if (!match) {
    throw new Error(`Unsupported dice notation: ${notation}`);
  }

  const [, countRaw, facesRaw, modifierRaw] = match;
  const count = Number(countRaw);
  const faces = Number(facesRaw);
  const modifier = Number(modifierRaw ?? 0);
  const random = createSeededRandom(seed);
  const rolls = Array.from({ length: count }, () => Math.floor(random() * faces) + 1);

  return {
    notation,
    rolls,
    modifier,
    total: rolls.reduce((sum, roll) => sum + roll, 0) + modifier
  };
}
