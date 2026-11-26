import type { Tool } from './define-tool.js';
import { diceTools } from './dice.js';
import { rulesTools } from './rules.js';

/** Every deterministic tool, in registration order. Domain modules are added as they migrate. */
export const toolTable: readonly Tool[] = [...diceTools, ...rulesTools];
