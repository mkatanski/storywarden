import type { RulesModule } from '@storywarden/rules';
import type { TransactionRunner } from '@storywarden/core/database';
import type { ActorsModule } from './characters.module';
import { AdvancementDerivedStateService } from './application/advancement/advancement-derived-state.service';
import { CharacterScope } from './application/characters/character-scope';
import {
  CharacterCreationService,
  loadCharacterCreationConfig,
  type SuggestCharacterCreation
} from './application/characters/character-creation.service';
import { createCharacterSchemaValidator } from './infrastructure/character-schema-validator';
import { CharacterService } from './application/characters/character.service';
import { CompendiumBlueprints } from './application/encounter-entities/compendium-blueprints';
import { EntityInstantiationService } from './application/encounter-entities/entity-instantiation.service';
import { OwnedCollectionLegality } from './application/owned-collections/owned-collection-legality';
import { AdvancementGrantedPowers } from './application/owned-collections/advancement-granted-powers';
import { OwnedRuntimeCollectionsService } from './application/owned-collections/owned-runtime-collections.service';
import type {
  ActorsSystem,
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProviderRegistry,
  CombatantRemoval,
  OwnedRuntimeCollectionsLookup
} from './application/ports/characters.ports';
import { RuntimeSubjectSheets } from './application/runtime-subject-sheets';
import { CharacterEffectExpiry } from './application/state/character-effect-expiry';
import { EffectStateService } from './application/state/effect-state.service';
import { CharacterStateProjectionService } from './application/state/character-state-projection.service';
import { RecoveryStateService } from './application/state/recovery-state.service';
import { ResourceStateService } from './application/state/resource-state.service';

/** The campaign and pinned system module the actors campaign module is built for. */
export type ActorsCampaignScope = {
  campaign: { id: string; systemModuleId: string; systemModuleVersion: string };
  system: ActorsSystem;
  /** The id of the rules pack built from the system; encounter blueprints come from it. */
  rulesPackId: string;
  dataDir: string;
  transaction: TransactionRunner;
  /** The registry the derived-state service resolves the system's advancement provider in. */
  advancementProviders: AdvancementDerivedStateProviderRegistry;
  advancementDerivedStateLookup?: AdvancementDerivedStateLookup;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
  generateCharacterSuggestion?: SuggestCharacterCreation;
};

/** What the actors campaign module receives: its scope, the modules it imports, and its port. */
export type ActorsCampaignModuleDeps = {
  scope: ActorsCampaignScope;
  actors: ActorsModule;
  rules: RulesModule;
  /** Removes an encounter entity's combatants; cadence's `CombatantRemover` implements it. */
  combatantRemoval: CombatantRemoval;
};

/**
 * The actors domain at campaign scope: everything that reads the pinned module's actor
 * definitions or is bound to one campaign. Construction reads the module's character schema and
 * creation config, and writes nothing.
 */
export class ActorsCampaignModule {
  readonly characterScope: CharacterScope;
  readonly advancementDerivedStateService: AdvancementDerivedStateService | undefined;
  readonly projectionService: CharacterStateProjectionService;
  readonly resourceStateService: ResourceStateService;
  readonly effectStateService: EffectStateService;
  readonly recoveryService: RecoveryStateService;
  /** The effect expiry cadence progression applies, to characters only. */
  readonly characterEffectExpiry: CharacterEffectExpiry;
  readonly ownedRuntimeCollections: OwnedRuntimeCollectionsService;
  readonly entityInstantiation: EntityInstantiationService;
  /** The sheets that resolution reads the named subjects from. */
  readonly subjectSheets: RuntimeSubjectSheets;
  readonly characterService: CharacterService;
  readonly creationService: CharacterCreationService;

  constructor({ scope, actors, rules, combatantRemoval }: ActorsCampaignModuleDeps) {
    const { campaign, system } = scope;

    this.characterScope = new CharacterScope(actors.characters, {
      campaignId: campaign.id,
      systemModuleId: campaign.systemModuleId,
      systemModuleVersion: campaign.systemModuleVersion
    });
    this.advancementDerivedStateService = system.advancementDerivedActorState
      ? new AdvancementDerivedStateService({
          system,
          repo: actors.characterDerivedState,
          providers: scope.advancementProviders
        })
      : undefined;
    this.projectionService = new CharacterStateProjectionService({
      resourceRepo: actors.runtimeSubjectResources,
      effectRepo: actors.runtimeSubjectEffects,
      resources: system.resources,
      effects: system.effects
    });
    this.resourceStateService = new ResourceStateService(
      actors.runtimeSubjectResources,
      system.resources.resources
    );
    this.effectStateService = new EffectStateService(
      actors.runtimeSubjectEffects,
      system.effects.effects
    );
    this.characterEffectExpiry = new CharacterEffectExpiry(this.effectStateService);
    this.recoveryService = new RecoveryStateService({
      recoveries: system.resources.recoveries,
      resourceDefinitions: system.resources.resources,
      effectDefinitions: system.effects.effects,
      resourceService: this.resourceStateService,
      effectService: this.effectStateService,
      transaction: scope.transaction
    });
    this.ownedRuntimeCollections = new OwnedRuntimeCollectionsService({
      ownedItems: actors.ownedItems,
      preparedPowers: actors.preparedPowers,
      grantedPowers: new AdvancementGrantedPowers(this.advancementDerivedStateService),
      legality: scope.ownedRuntimeCollectionsLookup
        ? new OwnedCollectionLegality(this.characterScope, scope.ownedRuntimeCollectionsLookup)
        : undefined
    });
    this.entityInstantiation = new EntityInstantiationService({
      entities: actors.encounterEntities,
      blueprints: new CompendiumBlueprints(rules.rules, scope.rulesPackId),
      combatants: combatantRemoval,
      resources: actors.runtimeSubjectResources,
      effects: actors.runtimeSubjectEffects
    });
    this.subjectSheets = new RuntimeSubjectSheets(this.characterScope, actors.encounterEntities);

    const validator = createCharacterSchemaValidator(system.character.schemaPath);

    this.characterService = new CharacterService({
      dataDir: scope.dataDir,
      repo: actors.characters,
      transaction: scope.transaction,
      projectionService: this.projectionService,
      advancementDerivedStateService: this.advancementDerivedStateService,
      advancementDerivedStateLookup: scope.advancementDerivedStateLookup,
      ownedRuntimeCollections: this.ownedRuntimeCollections,
      ownedRuntimeCollectionsLookup: scope.ownedRuntimeCollectionsLookup,
      system,
      validator
    });
    this.creationService = new CharacterCreationService(
      loadCharacterCreationConfig(system.character.creationPath),
      validator,
      scope.generateCharacterSuggestion ?? (() => Promise.resolve({}))
    );
  }
}
