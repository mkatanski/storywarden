// Public API of the checks library. Code outside libs/checks/ imports only from here.
// It exports the module, its port (as a value: it is an injection token), the commands other
// projects dispatch, the data types, the profiles loader, how a profile's parameter is described
// to the GM, and the tool classes, providers of the module that play registers.
export { loadCheckProfiles } from './infrastructure/check-profiles.loader';
export { ChecksSystemSource } from './application/ports/checks-system-source.port';
export type { ChecksSystem } from './application/ports/checks-system-source.port';
export { ChecksModule } from './checks.module';
export { ResolveAttackCommand } from './application/commands/resolve-attack.command';
export { ResolveCheckCommand } from './application/commands/resolve-check.command';
export { ResolveContestCommand } from './application/commands/resolve-contest.command';
export { ResolveSaveCommand } from './application/commands/resolve-save.command';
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
export { allowedArguments } from './domain/profile-parameters';
export type { ProfileParameter } from './domain/profile-parameters';
export { ChecksTools } from './presenters/mcp/checks.tools';
export { DiceTools } from './presenters/mcp/dice.tools';
