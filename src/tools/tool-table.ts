import { cadenceTools } from './cadence.js';
import type { Tool } from './define-tool.js';
import { characterTools } from './characters.js';
import { diceTools } from './dice.js';
import { effectTools } from './effects.js';
import { encounterEntityTools } from './encounter-entities.js';
import { narrativeTools } from './narrative.js';
import { ownedItemTools } from './owned-items.js';
import { powerTools } from './powers.js';
import { recoveryTools } from './recovery.js';
import { resolutionTools } from './resolution.js';
import { rulesTools } from './rules.js';
import { runtimeStateTools } from './runtime-state.js';
import { sceneTools } from './scene.js';

/** Every deterministic tool, in registration order. Domain modules are added as they migrate. */
export const toolTable: readonly Tool[] = [
  ...diceTools,
  ...rulesTools,
  ...characterTools,
  ...sceneTools,
  ...ownedItemTools,
  ...powerTools,
  ...encounterEntityTools,
  ...runtimeStateTools,
  ...effectTools,
  ...recoveryTools,
  ...narrativeTools,
  ...cadenceTools,
  ...resolutionTools
];
