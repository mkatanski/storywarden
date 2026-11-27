import path from 'node:path';
import {
  createDatabase,
  runInTransaction,
  runMigrations,
  type TransactionRunner
} from '#infra/db/database.js';
import {
  createCadenceStateRepository,
  createProgressionRepository
} from '#domains/cadence/index.js';
import {
  createCampaignRepository,
  createPolicyVersionRepository,
  createSessionRepository,
  createCheckpointService
} from '#domains/campaign/index.js';
import {
  createCharacterDerivedStateRepository,
  createCharacterRepository,
  createEncounterEntityRepository,
  createOwnedItemRepository,
  createPreparedPowerRepository,
  createRuntimeSubjectEffectRepository,
  createRuntimeSubjectResourceRepository
} from '#domains/actors/index.js';
import { AuditModule } from '#domains/audit/index.js';
import {
  createNarrativeConsequenceRepository,
  createNarrativeRefRepository,
  createNarrativeThreadRepository,
  createPendingNarrativeInfluenceRepository,
  createRelationshipStateRepository
} from '#domains/narrative/index.js';
import { createRulesService } from '#domains/rules/index.js';

/**
 * Opens and migrates the database at `dataFile` and builds every repository and database-level
 * service on it. This is the only side effect any runtime construction has.
 */
export function openStorage(dataFile: string) {
  const db = createDatabase(dataFile);

  runMigrations(db);

  const audit = new AuditModule(db);
  const transaction: TransactionRunner = (work) => runInTransaction(db, work);

  return {
    db,
    dataDir: path.dirname(dataFile),
    transaction,
    repos: {
      campaigns: createCampaignRepository(db),
      characters: createCharacterRepository(db),
      characterDerivedState: createCharacterDerivedStateRepository(db),
      encounterEntities: createEncounterEntityRepository(db),
      ownedItems: createOwnedItemRepository(db),
      preparedPowers: createPreparedPowerRepository(db),
      runtimeSubjectResources: createRuntimeSubjectResourceRepository(db),
      runtimeSubjectEffects: createRuntimeSubjectEffectRepository(db),
      progression: createProgressionRepository(db),
      cadenceState: createCadenceStateRepository(db),
      sessions: createSessionRepository(db),
      turns: audit.turns,
      explanations: audit.explanations,
      narrativeRefs: createNarrativeRefRepository(db),
      pendingNarrativeInfluences: createPendingNarrativeInfluenceRepository(db),
      relationships: createRelationshipStateRepository(db),
      narrativeConsequences: createNarrativeConsequenceRepository(db),
      narrativeThreads: createNarrativeThreadRepository(db),
      policyVersions: createPolicyVersionRepository(db)
    },
    rules: createRulesService(db),
    eventLog: audit.eventLog,
    checkpoints: createCheckpointService(db)
  };
}

export type Storage = ReturnType<typeof openStorage>;
