import path from 'node:path';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCadenceStateRepository } from '../db/repositories/cadence-state-repository.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createCharacterDerivedStateRepository } from '../db/repositories/character-derived-state-repository.js';
import { createCharacterRepository } from '../db/repositories/character-repository.js';
import { createEncounterEntityRepository } from '../db/repositories/encounter-entity-repository.js';
import { createExplanationRepository } from '../db/repositories/explanation-repository.js';
import { createNarrativeConsequenceRepository } from '../db/repositories/narrative-consequence-repository.js';
import { createNarrativeRefRepository } from '../db/repositories/narrative-ref-repository.js';
import { createNarrativeThreadRepository } from '../db/repositories/narrative-thread-repository.js';
import { createOwnedItemRepository } from '../db/repositories/owned-item-repository.js';
import { createPendingNarrativeInfluenceRepository } from '../db/repositories/pending-narrative-influence-repository.js';
import { createPolicyVersionRepository } from '../db/repositories/policy-version-repository.js';
import { createPreparedPowerRepository } from '../db/repositories/prepared-power-repository.js';
import { createProgressionRepository } from '../db/repositories/progression-repository.js';
import { createRelationshipStateRepository } from '../db/repositories/relationship-state-repository.js';
import { createRuntimeSubjectEffectRepository } from '../db/repositories/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '../db/repositories/runtime-subject-resource-repository.js';
import { createSessionRepository } from '../db/repositories/session-repository.js';
import { createTurnRepository } from '../db/repositories/turn-repository.js';
import { createCheckpointService } from '../engine/checkpoints.js';
import { createEventLog } from '../memory/event-log.js';
import { createRulesService } from '../rules/rules-service.js';

/**
 * Opens and migrates the database at `dataFile` and builds every repository and database-level
 * service on it. This is the only side effect any runtime construction has.
 */
export function openStorage(dataFile: string) {
  const db = createDatabase(dataFile);

  runMigrations(db);

  return {
    db,
    dataDir: path.dirname(dataFile),
    transaction: <T>(work: () => T): T => db.transaction(work)(),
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
      turns: createTurnRepository(db),
      explanations: createExplanationRepository(db),
      narrativeRefs: createNarrativeRefRepository(db),
      pendingNarrativeInfluences: createPendingNarrativeInfluenceRepository(db),
      relationships: createRelationshipStateRepository(db),
      narrativeConsequences: createNarrativeConsequenceRepository(db),
      narrativeThreads: createNarrativeThreadRepository(db),
      policyVersions: createPolicyVersionRepository(db)
    },
    rules: createRulesService(db),
    eventLog: createEventLog(db),
    checkpoints: createCheckpointService(db)
  };
}

export type Storage = ReturnType<typeof openStorage>;
