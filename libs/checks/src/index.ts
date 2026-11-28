// Public API of the checks library. Code outside libs/checks/ imports only from here.
// It exports the module, its port (as a value: it is an injection token), the injectable service,
// the data types, pure functions, the profiles loader, and the tool classes, providers of the
// module that play registers.
export { rollDice } from './domain/dice';
export { loadCheckProfiles } from './infrastructure/check-profiles.loader';
export { ChecksSystemSource } from './application/ports/checks-system-source.port';
export type { ChecksSystem } from './application/ports/checks-system-source.port';
export { ChecksModule } from './checks.module';
export { ChecksService } from './application/checks.service';
export type {
  AttackResolutionRequest,
  AttackResolutionResult,
  CheckProfile,
  CheckResolutionRequest,
  CheckResolutionResult,
  CheckResult,
  ContestResolutionRequest,
  ContestResolutionResult,
  SaveResolutionRequest,
  SaveResolutionResult
} from './domain/check.types';
export { ChecksTools } from './presenters/mcp/checks.tools';
export { DiceTools } from './presenters/mcp/dice.tools';
