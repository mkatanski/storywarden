import type { Tool } from './define-tool.js';
import { characterTools } from './characters.js';
import { diceTools } from './dice.js';
import { rulesTools } from './rules.js';
import { sceneTools } from './scene.js';

/** Every deterministic tool, in registration order. Domain modules are added as they migrate. */
export const toolTable: readonly Tool[] = [
  ...diceTools,
  ...rulesTools,
  ...characterTools,
  ...sceneTools
];
