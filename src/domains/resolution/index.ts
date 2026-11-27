// Public API of the resolution domain. Code outside src/domains/resolution/ imports only from here.
// It exports the data types and pure functions. Until SW-66 adds the resolution module, it also
// exports the service class as a value, because src/composition/ constructs it.
export { rollDice } from './dice.js';
export { loadResolutionProfiles } from './profile-loader.js';
export { ResolutionService } from './service.js';
export type { ResolutionProfile, ResolutionResult } from './types.js';
