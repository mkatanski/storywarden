import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import {
  DatabaseOptions,
  GameDatabase,
  TransactionRunner,
  type GameDb
} from '@storywarden/core/database';
import {
  AdvancementDerivedStateService,
  AdvancementProviders,
  CharacterCreationService,
  CharacterEffectExpiry,
  CharacterReconciliationRecorder,
  CharacterRepository,
  CharacterScope,
  CharacterService,
  CharacterStateProjectionService,
  EffectStateService,
  EntityInstantiationService,
  OwnedRuntimeCollectionsService,
  RecoveryStateService,
  ResourceStateService,
  RuntimeSubjectEffectRepository,
  RuntimeSubjectResourceRepository,
  RuntimeSubjectSheets,
  type AdvancementDerivedStateProviderRegistry
} from '@storywarden/characters';
import { EventLogRepository, ExplanationRepository, TurnRepository } from '@storywarden/audit';
import { ChecksService } from '@storywarden/checks';
import { CombatService } from '@storywarden/combat';
import {
  CampaignRepository,
  CanonRepository,
  CheckpointRepository,
  CheckpointService,
  PolicyService,
  PolicyVersionRepository,
  SessionRepository,
  StudioService
} from '@storywarden/campaigns';
import { GameSystemRegistry } from '@storywarden/game-systems';
import {
  NarrativeConsequenceRepository,
  NarrativeContextService,
  NarrativeInfluenceService,
  NarrativeRefRepository,
  NarrativeStateService,
  NarrativeThreadRepository,
  PendingNarrativeInfluenceRepository,
  RelationshipStateRepository
} from '@storywarden/narrative';
import { RulesRepository } from '@storywarden/rules';

/**
 * The providers of `CharactersModule` that the scopes hand on: singletons that take the campaign
 * or session of each call.
 */
export type CharacterProviders = {
  readonly characters: CharacterRepository;
  readonly runtimeSubjectEffects: RuntimeSubjectEffectRepository;
  readonly runtimeSubjectResources: RuntimeSubjectResourceRepository;
  readonly characterScope: CharacterScope;
  readonly advancementDerivedStateService: AdvancementDerivedStateService;
  readonly projectionService: CharacterStateProjectionService;
  readonly resourceStateService: ResourceStateService;
  readonly effectStateService: EffectStateService;
  readonly recoveryService: RecoveryStateService;
  /** The effect expiry combat progression applies, to characters only. */
  readonly characterEffectExpiry: CharacterEffectExpiry;
  readonly reconciliationRecorder: CharacterReconciliationRecorder;
  readonly ownedRuntimeCollections: OwnedRuntimeCollectionsService;
  readonly entityInstantiation: EntityInstantiationService;
  /** The sheets that checks read the named subjects from. */
  readonly subjectSheets: RuntimeSubjectSheets;
  readonly characterService: CharacterService;
  readonly creationService: CharacterCreationService;
};

/** Reads the providers of `CharactersModule` from the application context. */
function characterProvidersOf(app: INestApplicationContext): CharacterProviders {
  return {
    characters: app.get<CharacterRepository>(CharacterRepository),
    runtimeSubjectEffects: app.get<RuntimeSubjectEffectRepository>(RuntimeSubjectEffectRepository),
    runtimeSubjectResources: app.get<RuntimeSubjectResourceRepository>(
      RuntimeSubjectResourceRepository
    ),
    characterScope: app.get(CharacterScope),
    advancementDerivedStateService: app.get(AdvancementDerivedStateService),
    projectionService: app.get(CharacterStateProjectionService),
    resourceStateService: app.get(ResourceStateService),
    effectStateService: app.get(EffectStateService),
    recoveryService: app.get(RecoveryStateService),
    characterEffectExpiry: app.get(CharacterEffectExpiry),
    reconciliationRecorder: app.get(CharacterReconciliationRecorder),
    ownedRuntimeCollections: app.get(OwnedRuntimeCollectionsService),
    entityInstantiation: app.get(EntityInstantiationService),
    subjectSheets: app.get(RuntimeSubjectSheets),
    characterService: app.get(CharacterService),
    creationService: app.get(CharacterCreationService)
  };
}

/**
 * The providers of `CampaignsModule` that the scopes hand on: its repositories, and its services,
 * singletons that take the campaign or session of each call.
 */
export type CampaignProviders = {
  readonly campaigns: CampaignRepository;
  readonly canon: CanonRepository;
  readonly sessions: SessionRepository;
  readonly policyVersions: PolicyVersionRepository;
  readonly checkpoints: CheckpointRepository;
  readonly policyService: PolicyService;
  readonly studioService: StudioService;
  readonly checkpointService: CheckpointService;
};

/** Reads the providers of `CampaignsModule` from the application context. */
function campaignProvidersOf(app: INestApplicationContext): CampaignProviders {
  return {
    campaigns: app.get<CampaignRepository>(CampaignRepository),
    canon: app.get<CanonRepository>(CanonRepository),
    sessions: app.get<SessionRepository>(SessionRepository),
    policyVersions: app.get<PolicyVersionRepository>(PolicyVersionRepository),
    checkpoints: app.get<CheckpointRepository>(CheckpointRepository),
    policyService: app.get(PolicyService),
    studioService: app.get(StudioService),
    checkpointService: app.get(CheckpointService)
  };
}

/**
 * The providers of `NarrativeModule` that the scopes hand on: its repositories, and its services,
 * singletons that take the campaign or session of each call.
 */
export type NarrativeProviders = {
  readonly narrativeRefs: NarrativeRefRepository;
  readonly relationships: RelationshipStateRepository;
  readonly narrativeConsequences: NarrativeConsequenceRepository;
  readonly narrativeThreads: NarrativeThreadRepository;
  readonly pendingNarrativeInfluences: PendingNarrativeInfluenceRepository;
  readonly narrativeStateService: NarrativeStateService;
  readonly narrativeContextService: NarrativeContextService;
  readonly narrativeInfluenceService: NarrativeInfluenceService;
};

/** Reads the providers of `NarrativeModule` from the application context. */
function narrativeProvidersOf(app: INestApplicationContext): NarrativeProviders {
  return {
    narrativeRefs: app.get<NarrativeRefRepository>(NarrativeRefRepository),
    relationships: app.get<RelationshipStateRepository>(RelationshipStateRepository),
    narrativeConsequences: app.get<NarrativeConsequenceRepository>(NarrativeConsequenceRepository),
    narrativeThreads: app.get<NarrativeThreadRepository>(NarrativeThreadRepository),
    pendingNarrativeInfluences: app.get<PendingNarrativeInfluenceRepository>(
      PendingNarrativeInfluenceRepository
    ),
    narrativeStateService: app.get(NarrativeStateService),
    narrativeContextService: app.get(NarrativeContextService),
    narrativeInfluenceService: app.get(NarrativeInfluenceService)
  };
}

/** The providers of the application context that the app scope takes. */
export type AppScopeProviders = {
  readonly database: GameDatabase;
  readonly databaseOptions: DatabaseOptions;
  readonly transaction: TransactionRunner;
  readonly eventLog: EventLogRepository;
  readonly turns: TurnRepository;
  readonly explanations: ExplanationRepository;
  readonly rules: RulesRepository;
  readonly systems: GameSystemRegistry;
  readonly advancementProviders: AdvancementProviders;
  readonly characters: CharacterProviders;
  readonly combatService: CombatService;
  readonly checksService: ChecksService;
  readonly campaign: CampaignProviders;
  readonly narrative: NarrativeProviders;
};

/**
 * The app scope: the database connection, its transaction runner, the database file and its
 * directory, and the providers of the context libraries, all read from the application context.
 * The context owns the connection, and closing the context closes it.
 */
export class AppScope {
  readonly db: GameDb;
  readonly dataFile: string;
  readonly dataDir: string;
  /** Runs work in one transaction on `db`; a field, because it is handed on as a scope input. */
  readonly transaction: TransactionRunner;
  readonly eventLog: EventLogRepository;
  readonly turns: TurnRepository;
  readonly explanations: ExplanationRepository;
  readonly rules: RulesRepository;
  /** The installed system modules; a campaign's pinned module comes from here. */
  readonly systems: GameSystemRegistry;
  /** The registry the default advancement lookup of a pinned module's provider comes from. */
  readonly advancementProviders: AdvancementDerivedStateProviderRegistry;
  readonly characters: CharacterProviders;
  readonly combatService: CombatService;
  readonly checksService: ChecksService;
  readonly campaign: CampaignProviders;
  readonly narrative: NarrativeProviders;

  /** Keeps the providers of the application context, and the connection and file they share. */
  constructor(providers: AppScopeProviders) {
    const db = providers.database.connection;

    this.db = db;
    this.dataFile = providers.databaseOptions.file;
    this.dataDir = path.dirname(this.dataFile);
    this.transaction = providers.transaction;
    this.eventLog = providers.eventLog;
    this.turns = providers.turns;
    this.explanations = providers.explanations;
    this.rules = providers.rules;
    this.systems = providers.systems;
    this.advancementProviders = providers.advancementProviders.registry;
    this.characters = providers.characters;
    this.combatService = providers.combatService;
    this.checksService = providers.checksService;
    this.campaign = providers.campaign;
    this.narrative = providers.narrative;
  }

  /** The app scope on the providers of `app`. */
  static fromContext(app: INestApplicationContext): AppScope {
    return new AppScope({
      database: app.get<GameDatabase>(GameDatabase),
      databaseOptions: app.get<DatabaseOptions>(DatabaseOptions),
      transaction: app.get<TransactionRunner>(TransactionRunner),
      eventLog: app.get<EventLogRepository>(EventLogRepository),
      turns: app.get<TurnRepository>(TurnRepository),
      explanations: app.get<ExplanationRepository>(ExplanationRepository),
      rules: app.get<RulesRepository>(RulesRepository),
      systems: app.get<GameSystemRegistry>(GameSystemRegistry),
      advancementProviders: app.get<AdvancementProviders>(AdvancementProviders),
      characters: characterProvidersOf(app),
      combatService: app.get(CombatService),
      checksService: app.get(ChecksService),
      campaign: campaignProvidersOf(app),
      narrative: narrativeProvidersOf(app)
    });
  }
}
