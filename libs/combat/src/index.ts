// Public API of the combat library. Code outside libs/combat/ imports only from here.
// It exports the module, its ports (as values: they are injection tokens) and the types of their
// signatures, the combatant remover, the query and the command factory other projects dispatch,
// the definitions loader and the data types, and the tool class, a provider of the module that
// play registers. The `Drizzle*` adapters are not exported; specs import them from the `testing`
// entry point.
export { CombatModule } from './combat.module';
export { CombatStateRepository } from './application/ports/combat-state.repository';
export { ProgressionRepository } from './application/ports/progression.repository';
export type { AppendBatchInput } from './application/ports/progression.repository';
export { CombatSystemSource } from './application/ports/combat-system-source.port';
export type { CombatSystem } from './application/ports/combat-system-source.port';
export { CombatantRemover } from './application/combatant-remover';
export { CombatSessionEncounters } from './application/combat-session-encounters';
export { combatCommandFor } from './application/commands/combat-command-for';
export { GetCombatStateQuery } from './application/queries/get-combat-state.query';
export { loadCombatDefinitions } from './infrastructure/combat-definitions.loader';
export { combatCommandSchema } from './domain/combat.types';
export type {
  CombatCommand,
  CombatDefinitionsDocument,
  CombatMutationResult
} from './domain/combat.types';
export type { CombatSnapshotReadModel } from './domain/read-models/combat-snapshot.read-model';
export type {
  CombatantSlotState,
  CounterKey,
  CounterState,
  ElapsedIncrement,
  ElapsedKey,
  ElapsedState,
  EncounterCombatantState,
  EncounterState,
  RestState,
  SessionCombatState,
  TravelState
} from './domain/read-models/combat-state.types';
export type { ProgressionRecord, ProgressionRecordDraft } from './domain/progression-record.types';
export { CombatTools } from './presenters/mcp/combat.tools';
