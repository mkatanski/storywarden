import { createSeededRandom } from './seeded-random';

export function rollDice(notation: string, seed: number) {
  const match = /^(\d+)d(\d+)([+-]\d+)?$/.exec(notation);

  if (!match) {
    throw new Error(`Unsupported dice notation: ${notation}`);
  }

  const [, countRaw, facesRaw] = match;
  // The modifier group is optional, so it is undefined for notation such as "2d6".
  const modifierRaw = match.at(3);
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
