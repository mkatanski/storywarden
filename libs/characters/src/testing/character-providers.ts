import type {
  DatabaseOptions,
  DrizzleDatabase,
  TransactionRunner
} from '@storywarden/core/database';
import type { EventLogRepository } from '@storywarden/audit';
import type { RulesRepository } from '@storywarden/rules';
import { AdvancementDerivedStateService } from '../application/advancement/advancement-derived-state.service';
import { CampaignSheets } from '../application/characters/campaign-sheets';
import { CharacterProjections } from '../application/characters/character-projections';
import { DerivedStateCompiler } from '../application/characters/derived-state-compiler';
import { NewCharacters } from '../application/characters/new-characters';
import { RuntimeCollectionSeeder } from '../application/characters/runtime-collection-seeder';
import { CharacterScope } from '../application/characters/character-scope';
import { CompendiumBlueprints } from '../application/encounter-entities/compendium-blueprints';
import { EncounterEntityDerivedCaches } from '../application/encounter-entities/encounter-entity-derived-caches';
import { EncounterEntityScope } from '../application/encounter-entities/encounter-entity-scope';
import { AdvancementGrantedPowers } from '../application/owned-collections/advancement-granted-powers';
import { CharacterCollectionRules } from '../application/owned-collections/character-collection-rules';
import { OwnedCollections } from '../application/owned-collections/owned-collections';
import type { AdvancementProviders } from '../application/ports/advancement-providers.port';
import type { CharacterRulesLookups } from '../application/ports/character-rules-lookups.port';
import type { CharactersSystemSource } from '../application/ports/characters-system-source.port';
import type { CombatantRemoval } from '../application/ports/combatant-removal.port';
import type { SessionEncounters } from '../application/ports/session-encounters.port';
import { RuntimeSubjectScope } from '../application/runtime-subject-scope';
import { RuntimeSubjectSheets } from '../application/runtime-subject-sheets';
import { CharacterEffectExpiry } from '../application/state/character-effect-expiry';
import { CharacterReconciliationRecorder } from '../application/state/character-reconciliation-recorder';
import { CharacterStateProjectionService } from '../application/state/character-state-projection.service';
import { RecoveryStateService } from '../application/state/recovery-state.service';
import { FileSystemCharacterCreationConfigs } from '../infrastructure/file-system-character-creation-configs';
import { FileSystemCharacterSchemas } from '../infrastructure/file-system-character-schemas';
import { FileSystemCharacterSheetFiles } from '../infrastructure/file-system-character-sheet-files';
import { DrizzleCharacterDerivedStateRepository } from '../infrastructure/persistence/drizzle-character-derived-state.repository';
import { DrizzleCharacterRepository } from '../infrastructure/persistence/drizzle-character.repository';
import { DrizzleEncounterEntityRepository } from '../infrastructure/persistence/drizzle-encounter-entity.repository';
import { DrizzleOwnedItemRepository } from '../infrastructure/persistence/drizzle-owned-item.repository';
import { DrizzleOwnedCollectionRepository } from '../infrastructure/persistence/drizzle-owned-collection.repository';
import { DrizzlePreparedPowerRepository } from '../infrastructure/persistence/drizzle-prepared-power.repository';
import { DrizzleRuntimeSubjectEffectRepository } from '../infrastructure/persistence/drizzle-runtime-subject-effect.repository';
import { DrizzleRuntimeSubjectResourceRepository } from '../infrastructure/persistence/drizzle-runtime-subject-resource.repository';
import { DrizzleRuntimeSubjectStateRepository } from '../infrastructure/persistence/drizzle-runtime-subject-state.repository';

/** What `CharactersModule` takes from the application: the database, and the ports it injects. */
export type CharacterProviderInputs = {
  database: DrizzleDatabase;
  /** Its folder is the data directory the sheet files live in. */
  databaseOptions: DatabaseOptions;
  transaction: TransactionRunner;
  eventLog: EventLogRepository;
  rules: RulesRepository;
  systems: CharactersSystemSource;
  advancementProviders: AdvancementProviders;
  rulesLookups: CharacterRulesLookups;
  combatantRemoval: CombatantRemoval;
  /** Combat implements it; `SeededSessionEncounters` reads the encounters a spec seeded. */
  sessionEncounters: SessionEncounters;
};

/**
 * Every provider of `CharactersModule` but its command and query handlers, built with `new` in the
 * order Nest resolves them, for specs without an application context. `openCharacters` builds
 * the handlers on real buses.
 */
export function createCharacterProviders(inputs: CharacterProviderInputs) {
  const { database, systems, rulesLookups } = inputs;
  const characters = new DrizzleCharacterRepository(database);
  const characterDerivedState = new DrizzleCharacterDerivedStateRepository(database);
  const encounterEntities = new DrizzleEncounterEntityRepository(database);
  const runtimeSubjectEffects = new DrizzleRuntimeSubjectEffectRepository(database);
  const runtimeSubjectResources = new DrizzleRuntimeSubjectResourceRepository(database);
  const runtimeSubjectStates = new DrizzleRuntimeSubjectStateRepository(database);
  const schemas = new FileSystemCharacterSchemas(systems);
  const characterScope = new CharacterScope(characters);
  const encounterEntityScope = new EncounterEntityScope(
    encounterEntities,
    inputs.sessionEncounters
  );
  const advancementDerivedStateService = new AdvancementDerivedStateService(
    characterDerivedState,
    inputs.advancementProviders,
    systems
  );
  const projectionService = new CharacterStateProjectionService(runtimeSubjectStates, systems);
  const ownedItems = new DrizzleOwnedItemRepository(database);
  const preparedPowers = new DrizzlePreparedPowerRepository(database);
  const ownedCollectionRepository = new DrizzleOwnedCollectionRepository(database);
  const ownedCollections = new OwnedCollections(
    ownedCollectionRepository,
    ownedItems,
    preparedPowers,
    new AdvancementGrantedPowers(advancementDerivedStateService),
    new CharacterCollectionRules(characters, advancementDerivedStateService, rulesLookups)
  );
  const derivedStateCompiler = new DerivedStateCompiler(
    advancementDerivedStateService,
    ownedCollections,
    rulesLookups
  );
  const sheetFiles = new FileSystemCharacterSheetFiles(inputs.databaseOptions);

  return {
    characters,
    characterDerivedState,
    encounterEntities,
    runtimeSubjectEffects,
    runtimeSubjectResources,
    runtimeSubjectStates,
    characterScope,
    encounterEntityScope,
    runtimeSubjectScope: new RuntimeSubjectScope(characterScope, encounterEntityScope),
    advancementDerivedStateService,
    projectionService,
    recoveryService: new RecoveryStateService(systems, runtimeSubjectStates, inputs.transaction),
    characterEffectExpiry: new CharacterEffectExpiry(
      runtimeSubjectEffects,
      runtimeSubjectStates,
      systems
    ),
    reconciliationRecorder: new CharacterReconciliationRecorder(
      inputs.eventLog,
      runtimeSubjectResources
    ),
    ownedItems,
    preparedPowers,
    ownedCollectionRepository,
    ownedCollections,
    compendiumBlueprints: new CompendiumBlueprints(inputs.rules, systems),
    combatantRemoval: inputs.combatantRemoval,
    subjectSheets: new RuntimeSubjectSheets(
      characterScope,
      encounterEntityScope,
      new EncounterEntityDerivedCaches(advancementDerivedStateService, rulesLookups)
    ),
    creationConfigs: new FileSystemCharacterCreationConfigs(systems),
    schemas,
    sheetFiles,
    derivedStateCompiler,
    newCharacters: new NewCharacters(
      characters,
      inputs.transaction,
      projectionService,
      advancementDerivedStateService,
      systems,
      schemas,
      sheetFiles,
      derivedStateCompiler,
      new RuntimeCollectionSeeder(ownedCollections)
    ),
    campaignSheets: new CampaignSheets(
      characters,
      inputs.transaction,
      projectionService,
      advancementDerivedStateService,
      ownedCollections,
      systems,
      schemas,
      sheetFiles,
      derivedStateCompiler
    ),
    characterProjections: new CharacterProjections(
      characters,
      inputs.transaction,
      projectionService,
      advancementDerivedStateService,
      systems,
      derivedStateCompiler
    )
  };
}

/** The providers `createCharacterProviders` builds. */
export type CharacterProviders = ReturnType<typeof createCharacterProviders>;
