// Public API of the resolution domain. Code outside src/domains/resolution/ imports only from here.
// It exports the service class as a type, its migration wrapper, the data types, and pure
// functions.
export { rollDice } from './dice.js';
export { loadResolutionProfiles } from './profile-loader.js';
export { createResolutionService } from './service.js';
export type { ResolutionService } from './service.js';
export type { ResolutionProfile, ResolutionResult } from './types.js';
