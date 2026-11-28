// Public API of the checks library. Code outside libs/checks/ imports only from here.
// It exports the module, the port and the data types, the service class as a type, pure functions,
// and the tool classes that play's tools module builds. Only the module constructs the service.
export { rollDice } from './domain/dice';
export { loadResolutionProfiles } from './infrastructure/check-profiles.loader';
export type { ResolutionSystem } from './application/ports/checks-system-source.port';
export { ResolutionCampaignModule } from './checks.module';
export type { ResolutionService } from './application/checks.service';
export type { ResolutionSubjects } from './application/checks-service/lookup';
export type { ResolutionProfile, ResolutionResult } from './domain/check.types';
export { ResolutionTools } from './presenters/mcp/checks.tools';
export { DiceTools } from './presenters/mcp/dice.tools';
