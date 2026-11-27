import path from 'node:path';
import {
  createDatabase,
  runInTransaction,
  runMigrations,
  type GameDb,
  type TransactionRunner
} from '#infra/db/database.js';
import {
  SqliteCadenceStateRepository,
  SqliteProgressionRepository,
  type CadenceStateRepository,
  type ProgressionRepository
} from '#domains/cadence/index.js';
import {
  SqliteCampaignRepository,
  SqliteCheckpointService,
  SqlitePolicyVersionRepository,
  SqliteSessionRepository,
  type CampaignRepository,
  type CheckpointService,
  type PolicyVersionRepository,
  type SessionRepository
} from '#domains/campaign/index.js';
import {
  SqliteCharacterDerivedStateRepository,
  SqliteCharacterRepository,
  SqliteEncounterEntityRepository,
  SqliteOwnedItemRepository,
  SqlitePreparedPowerRepository,
  SqliteRuntimeSubjectEffectRepository,
  SqliteRuntimeSubjectResourceRepository,
  type CharacterDerivedStateRepository,
  type CharacterRepository,
  type EncounterEntityRepository,
  type OwnedItemRepository,
  type PreparedPowerRepository,
  type RuntimeSubjectEffectRepository,
  type RuntimeSubjectResourceRepository
} from '#domains/actors/index.js';
import {
  AuditModule,
  type EventLog,
  type ExplanationRepository,
  type TurnRepository
} from '#domains/audit/index.js';
import {
  SqliteNarrativeConsequenceRepository,
  SqliteNarrativeRefRepository,
  SqliteNarrativeThreadRepository,
  SqlitePendingNarrativeInfluenceRepository,
  SqliteRelationshipStateRepository,
  type NarrativeConsequenceRepository,
  type NarrativeRefRepository,
  type NarrativeThreadRepository,
  type PendingNarrativeInfluenceRepository,
  type RelationshipStateRepository
} from '#domains/narrative/index.js';
import { SqliteRulesService, type RulesService } from '#domains/rules/index.js';

/** Every repository on the database, typed as its interface. */
export type StorageRepositories = {
  campaigns: CampaignRepository;
  characters: CharacterRepository;
  characterDerivedState: CharacterDerivedStateRepository;
  encounterEntities: EncounterEntityRepository;
  ownedItems: OwnedItemRepository;
  preparedPowers: PreparedPowerRepository;
  runtimeSubjectResources: RuntimeSubjectResourceRepository;
  runtimeSubjectEffects: RuntimeSubjectEffectRepository;
  progression: ProgressionRepository;
  cadenceState: CadenceStateRepository;
  sessions: SessionRepository;
  turns: TurnRepository;
  explanations: ExplanationRepository;
  narrativeRefs: NarrativeRefRepository;
  pendingNarrativeInfluences: PendingNarrativeInfluenceRepository;
  relationships: RelationshipStateRepository;
  narrativeConsequences: NarrativeConsequenceRepository;
  narrativeThreads: NarrativeThreadRepository;
  policyVersions: PolicyVersionRepository;
};

/** The app scope: the database, its transaction runner, and everything built on it. */
export type Storage = {
  db: GameDb;
  dataDir: string;
  transaction: TransactionRunner;
  repos: StorageRepositories;
  rules: RulesService;
  eventLog: EventLog;
  checkpoints: CheckpointService;
};

/**
 * Opens and migrates the database at `dataFile` and builds every repository and database-level
 * service on it. This is the only side effect any runtime construction has.
 */
export function openStorage(dataFile: string): Storage {
  const db = createDatabase(dataFile);

  runMigrations(db);

  const audit = new AuditModule(db);
  const transaction: TransactionRunner = (work) => runInTransaction(db, work);

  return {
    db,
    dataDir: path.dirname(dataFile),
    transaction,
    repos: {
      campaigns: new SqliteCampaignRepository(db),
      characters: new SqliteCharacterRepository(db),
      characterDerivedState: new SqliteCharacterDerivedStateRepository(db),
      encounterEntities: new SqliteEncounterEntityRepository(db),
      ownedItems: new SqliteOwnedItemRepository(db),
      preparedPowers: new SqlitePreparedPowerRepository(db),
      runtimeSubjectResources: new SqliteRuntimeSubjectResourceRepository(db),
      runtimeSubjectEffects: new SqliteRuntimeSubjectEffectRepository(db),
      progression: new SqliteProgressionRepository(db),
      cadenceState: new SqliteCadenceStateRepository(db),
      sessions: new SqliteSessionRepository(db),
      turns: audit.turns,
      explanations: audit.explanations,
      narrativeRefs: new SqliteNarrativeRefRepository(db),
      pendingNarrativeInfluences: new SqlitePendingNarrativeInfluenceRepository(db),
      relationships: new SqliteRelationshipStateRepository(db),
      narrativeConsequences: new SqliteNarrativeConsequenceRepository(db),
      narrativeThreads: new SqliteNarrativeThreadRepository(db),
      policyVersions: new SqlitePolicyVersionRepository(db)
    },
    rules: new SqliteRulesService(db),
    eventLog: audit.eventLog,
    checkpoints: new SqliteCheckpointService(db)
  };
}
