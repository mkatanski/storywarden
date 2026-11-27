import path from 'node:path';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { createCadenceStateRepository } from '#domains/cadence/cadence-state-repository.js';
import { createCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { createCharacterDerivedStateRepository } from '#domains/actors/advancement/character-derived-state-repository.js';
import { createCharacterRepository } from '#domains/actors/characters/character-repository.js';
import { createEncounterEntityRepository } from '#domains/actors/encounter-entities/encounter-entity-repository.js';
import { createExplanationRepository } from '#domains/audit/explanation-repository.js';
import { createNarrativeConsequenceRepository } from '#domains/narrative/narrative-consequence-repository.js';
import { createNarrativeRefRepository } from '#domains/narrative/narrative-ref-repository.js';
import { createNarrativeThreadRepository } from '#domains/narrative/narrative-thread-repository.js';
import { createOwnedItemRepository } from '#domains/actors/owned-collections/owned-item-repository.js';
import { createPendingNarrativeInfluenceRepository } from '#domains/narrative/pending-narrative-influence-repository.js';
import { createPolicyVersionRepository } from '#domains/campaign/policy/policy-version-repository.js';
import { createPreparedPowerRepository } from '#domains/actors/owned-collections/prepared-power-repository.js';
import { createProgressionRepository } from '#domains/cadence/progression-repository.js';
import { createRelationshipStateRepository } from '#domains/narrative/relationship-state-repository.js';
import { createRuntimeSubjectEffectRepository } from '#domains/actors/state/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '#domains/actors/state/runtime-subject-resource-repository.js';
import { createSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { createTurnRepository } from '#domains/audit/turn-repository.js';
import { createCheckpointService } from '#domains/campaign/checkpoints.js';
import { createEventLog } from '#domains/audit/event-log.js';
import { createRulesService } from '#domains/rules/rules-service.js';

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
