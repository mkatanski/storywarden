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
  CampaignModule,
  CampaignStudioModule,
  type CampaignStudioScope
} from '@storywarden/campaigns';
import { GameSystemRegistry } from '@storywarden/game-systems';
import { NarrativeModule } from '@storywarden/narrative';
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
  /** The sheets that resolution reads the named subjects from. */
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
};

/**
 * The app scope: the database connection, its transaction runner, the database file and its
 * directory, the providers of the context libraries that are Nest modules already, and the
 * app-scope module of each other library, which hold every other repository on the connection. It
 * builds what is not a Nest provider yet on what the application context provides; the context
 * owns the connection, and closing the context closes it.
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
  readonly campaign: CampaignModule;
  readonly narrative: NarrativeModule;

  /** Builds the app-scope modules of the other libraries on the connection the providers share. */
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
    this.campaign = new CampaignModule(db);
    this.narrative = new NarrativeModule(db);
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
      checksService: app.get(ChecksService)
    });
  }

  /**
   * Builds the campaign studio module on this scope. It needs a campaign id and a draft generator,
   * not the pinned system module, so it stands apart from `CampaignScope`.
   */
  createCampaignStudio(scope: CampaignStudioScope): CampaignStudioModule {
    return new CampaignStudioModule(scope, this.campaign);
  }
}
