import type {
  DatabaseOptions,
  DrizzleDatabase,
  TransactionRunner
} from '@storywarden/core/database';
import type { EventLogRepository } from '@storywarden/audit';
import type { RulesRepository } from '@storywarden/rules';
import { AdvancementDerivedStateService } from '../application/advancement/advancement-derived-state.service';
import { CharacterCreationService } from '../application/characters/character-creation.service';
import { CharacterScope } from '../application/characters/character-scope';
import { CharacterService } from '../application/characters/character.service';
import { CompendiumBlueprints } from '../application/encounter-entities/compendium-blueprints';
import { EntityInstantiationService } from '../application/encounter-entities/entity-instantiation.service';
import { AdvancementGrantedPowers } from '../application/owned-collections/advancement-granted-powers';
import { OwnedCollectionLegality } from '../application/owned-collections/owned-collection-legality';
import { OwnedRuntimeCollectionsService } from '../application/owned-collections/owned-runtime-collections.service';
import type { AdvancementProviders } from '../application/ports/advancement-providers.port';
import type { CharacterRulesLookups } from '../application/ports/character-rules-lookups.port';
import type { CharactersSystemSource } from '../application/ports/characters-system-source.port';
import type { CombatantRemoval } from '../application/ports/combatant-removal.port';
import { RuntimeSubjectSheets } from '../application/runtime-subject-sheets';
import { CharacterEffectExpiry } from '../application/state/character-effect-expiry';
import { CharacterReconciliationRecorder } from '../application/state/character-reconciliation-recorder';
import { CharacterStateProjectionService } from '../application/state/character-state-projection.service';
import { EffectStateService } from '../application/state/effect-state.service';
import { RecoveryStateService } from '../application/state/recovery-state.service';
import { ResourceStateService } from '../application/state/resource-state.service';
import { FileSystemCharacterCreationConfigs } from '../infrastructure/file-system-character-creation-configs';
import { FileSystemCharacterSchemas } from '../infrastructure/file-system-character-schemas';
import { FileSystemCharacterSheetFiles } from '../infrastructure/file-system-character-sheet-files';
import { DrizzleCharacterDerivedStateRepository } from '../infrastructure/persistence/drizzle-character-derived-state.repository';
import { DrizzleCharacterRepository } from '../infrastructure/persistence/drizzle-character.repository';
import { DrizzleEncounterEntityRepository } from '../infrastructure/persistence/drizzle-encounter-entity.repository';
import { DrizzleOwnedItemRepository } from '../infrastructure/persistence/drizzle-owned-item.repository';
import { DrizzlePreparedPowerRepository } from '../infrastructure/persistence/drizzle-prepared-power.repository';
import { DrizzleRuntimeSubjectEffectRepository } from '../infrastructure/persistence/drizzle-runtime-subject-effect.repository';
import { DrizzleRuntimeSubjectResourceRepository } from '../infrastructure/persistence/drizzle-runtime-subject-resource.repository';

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
};

/**
 * Every provider of `CharactersModule`, built with `new` in the order Nest resolves them, for
 * specs without an application context.
 */
export function createCharacterProviders(inputs: CharacterProviderInputs) {
  const { database, systems, rulesLookups } = inputs;
  const characters = new DrizzleCharacterRepository(database);
  const characterDerivedState = new DrizzleCharacterDerivedStateRepository(database);
  const encounterEntities = new DrizzleEncounterEntityRepository(database);
  const runtimeSubjectEffects = new DrizzleRuntimeSubjectEffectRepository(database);
  const runtimeSubjectResources = new DrizzleRuntimeSubjectResourceRepository(database);
  const schemas = new FileSystemCharacterSchemas(systems);
  const characterScope = new CharacterScope(characters);
  const advancementDerivedStateService = new AdvancementDerivedStateService(
    characterDerivedState,
    inputs.advancementProviders,
    systems
  );
  const projectionService = new CharacterStateProjectionService(
    runtimeSubjectResources,
    runtimeSubjectEffects,
    systems
  );
  const resourceStateService = new ResourceStateService(runtimeSubjectResources, systems);
  const effectStateService = new EffectStateService(runtimeSubjectEffects, systems);
  const ownedRuntimeCollections = new OwnedRuntimeCollectionsService(
    new DrizzleOwnedItemRepository(database),
    new DrizzlePreparedPowerRepository(database),
    new AdvancementGrantedPowers(advancementDerivedStateService),
    new OwnedCollectionLegality(characterScope, rulesLookups)
  );

  return {
    characters,
    characterDerivedState,
    encounterEntities,
    runtimeSubjectEffects,
    runtimeSubjectResources,
    characterScope,
    advancementDerivedStateService,
    projectionService,
    resourceStateService,
    effectStateService,
    recoveryService: new RecoveryStateService(
      systems,
      resourceStateService,
      effectStateService,
      inputs.transaction
    ),
    characterEffectExpiry: new CharacterEffectExpiry(effectStateService),
    reconciliationRecorder: new CharacterReconciliationRecorder(
      inputs.eventLog,
      runtimeSubjectResources
    ),
    ownedRuntimeCollections,
    entityInstantiation: new EntityInstantiationService(
      encounterEntities,
      new CompendiumBlueprints(inputs.rules, systems),
      inputs.combatantRemoval,
      runtimeSubjectResources,
      runtimeSubjectEffects
    ),
    subjectSheets: new RuntimeSubjectSheets(characterScope, encounterEntities),
    characterService: new CharacterService(
      characters,
      inputs.transaction,
      projectionService,
      advancementDerivedStateService,
      ownedRuntimeCollections,
      systems,
      rulesLookups,
      schemas,
      new FileSystemCharacterSheetFiles(inputs.databaseOptions)
    ),
    creationService: new CharacterCreationService(
      schemas,
      new FileSystemCharacterCreationConfigs(systems)
    )
  };
}

/** The providers `createCharacterProviders` builds. */
export type CharacterProviders = ReturnType<typeof createCharacterProviders>;
