// Public API of the resolution domain. Code outside src/domains/resolution/ imports only from here.
// It exports the module, the port and the data types, the service class as a type, and pure
// functions. Only the module constructs the service.
export { rollDice } from './dice.js';
export { loadResolutionProfiles } from './profile-loader.js';
export type { ResolutionSystem } from './ports.js';
export { ResolutionCampaignModule } from './resolution-campaign-module.js';
export type { ResolutionService } from './service.js';
export type { ResolutionSubjects } from './service/lookup.js';
export type { ResolutionProfile, ResolutionResult } from './types.js';
