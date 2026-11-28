// Public API of @storywarden/core/database: the module that provides the connection, the Drizzle
// client on it and the transaction runner; the Drizzle schema of every context's tables; running
// Drizzle queries and parsing rows; and the migrations.
export type { GameDb, RunResult } from './database';
export { createDatabase, runInTransaction } from './database';
export { DatabaseModule } from './database.module';
export type { DatabaseModuleAsyncOptions } from './database.module';
export { DatabaseOptions } from './database-options';
export { DrizzleDatabase } from './drizzle-database';
export type { DrizzleDb } from './drizzle-database';
export type { RowShape } from './drizzle-queries';
export { runStatement, selectExists, selectRow, selectRows } from './drizzle-queries';
export { GameDatabase } from './game-database';
export { runMigrations } from './migration-runner';
export type { ExistsQuery, RowQuery } from './row-query';
export { parseJsonColumn, prepareExistsQuery, prepareRowQuery } from './row-query';
export { eventLog, turnExplanations, turns } from './schema/audit.schema';
export {
  campaignPolicyVersions,
  campaigns,
  canonEntries,
  checkpoints,
  sessionSceneState,
  sessions
} from './schema/campaigns.schema';
export {
  characterDerivedStateDocuments,
  instantiatedEncounterEntities,
  ownedItemInstances,
  preparedPowerStates,
  runtimeCharacters,
  runtimeSubjectEffectStates,
  runtimeSubjectResourceStates
} from './schema/characters.schema';
export {
  combatantSlotStates,
  encounterCombatantStates,
  encounterStates,
  progressionCounterState,
  progressionElapsedState,
  progressionRecords,
  restStates,
  sessionCadenceState,
  travelStates
} from './schema/combat.schema';
export {
  campaignNarrativeRefs,
  narrativeConsequences,
  narrativeThreads,
  pendingNarrativeInfluences,
  relationshipStates
} from './schema/narrative.schema';
export {
  compendiumFacets,
  compendiumRecords,
  compendiumRelationships,
  playBundleRecipes,
  rulesSections
} from './schema/rules.schema';
export { TransactionRunner } from './transaction-runner';
export type { SyncWork } from './transaction-runner';
