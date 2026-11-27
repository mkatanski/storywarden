// Public API of the resolution domain. Code outside src/domains/resolution/ imports only from here.
export { rollDice } from './dice.js';
export { loadResolutionProfiles } from './profile-loader.js';
export { createResolutionService } from './service.js';
export type { ResolutionProfile, ResolutionResult } from './types.js';
