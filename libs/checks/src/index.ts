// Public API of the checks library. Code outside libs/checks/ imports only from here.
// It exports the module, the port and the data types, the service class as a type, pure functions,
// and the tool classes that play's tools module builds. Only the module constructs the service.
export { rollDice } from './domain/dice';
export { loadCheckProfiles } from './infrastructure/check-profiles.loader';
export type { ChecksSystem } from './application/ports/checks-system-source.port';
export { ResolutionCampaignModule } from './checks.module';
export type { ChecksService } from './application/checks.service';
export type { CheckSubjects } from './application/checks-service/lookup';
export type { CheckProfile, CheckResult } from './domain/check.types';
export { ChecksTools } from './presenters/mcp/checks.tools';
export { DiceTools } from './presenters/mcp/dice.tools';
