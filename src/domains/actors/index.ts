// Public API of the actors domain. Code outside src/domains/actors/ imports only from here.
// It exports the modules, the interfaces, ports and data types, the service classes as types, and
// functions. Only the modules construct the classes, so no `Sqlite*` class is exported.
export { ActorsCampaignModule } from './actors-campaign-module.js';
export type { ActorsCampaignModuleDeps, ActorsCampaignScope } from './actors-campaign-module.js';
export { ActorsModule } from './actors-module.js';
export { ActorsSessionModule } from './actors-session-module.js';
export type { ActorsSessionScope } from './actors-session-module.js';
export type {
  CharacterDerivedStateRecord,
  CharacterDerivedStateRepository
} from './advancement/character-derived-state-repository.js';
export {
  createDefaultAdvancementLookup,
  hasAdvancementDerivedStateProvider,
  resolveAdvancementDerivedStateProviderFrom,
  withLookupCheck
} from './advancement/provider-registry.js';
export { rebuildCharacterDerivedStateIfStale } from './advancement/runtime-repair.js';
export { assertAdvancementDerivedStateLookupConfigured } from './advancement/service.js';
export type {
  AdvancementDerivedStateService,
  AdvancementDerivedStateServiceDeps,
  CompileCharacterDerivedStateInput
} from './advancement/service.js';
export {
  advancementDerivedActorStateConfigSchema,
  advancementStateSchema
} from './advancement/types.js';
export type { AdvancementDerivedActorStateConfig, AdvancementState } from './advancement/types.js';
export type { CharacterScope } from './characters/character-scope.js';
export type {
  CharacterRepository,
  StoredRuntimeCharacter,
  UpsertRuntimeCharacterInput
} from './characters/character-repository.js';
export { CreationStepHasNoOptionsError } from './characters/creation-errors.js';
export { creationConfigSchema } from './characters/creation-service.js';
export type {
  CharacterCreationService,
  CharacterCreationSuggestion,
  SuggestCharacterCreation
} from './characters/creation-service.js';
export type { CharacterCreationDraft } from './characters/creation-types.js';
export { createCharacterSchemaValidator } from './characters/schema-validator.js';
export type { CharacterSchemaValidator } from './characters/schema-validator.js';
export { isCharacterInScope } from './characters/scope.js';
export type { ScopeCoordinates } from './characters/scope.js';
export type { CharacterService, CharacterServiceDeps } from './characters/service.js';
export type { CharacterSummary } from './characters/types.js';
export type { CompendiumBlueprints } from './encounter-entities/compendium-blueprints.js';
export type {
  CreateEncounterEntityInput,
  EncounterEntityRepository
} from './encounter-entities/encounter-entity-repository.js';
export type {
  EncounterEntitySeeder,
  EntityInstantiationService,
  EntityInstantiationServiceDeps,
  InstantiateEncounterEntityInput,
  RemoveEncounterEntityInput
} from './encounter-entities/service.js';
export type { EncounterBlueprint } from './encounter-entities/types.js';
export type {
  ItemLocationChange,
  OwnedCollectionLegality,
  PowerPreparation
} from './owned-collections/collection-legality.js';
export type { AdvancementGrantedPowers } from './owned-collections/granted-powers.js';
export type {
  CreateOwnedItemInput,
  OwnedItemRepository,
  UpdateOwnedItemLocationInput
} from './owned-collections/owned-item-repository.js';
export type {
  CreatePreparedPowerInput,
  PreparedPowerRepository
} from './owned-collections/prepared-power-repository.js';
export type {
  CharacterCollectionsReconciliation,
  IllegalItemAssignment,
  OwnedRuntimeCollectionsService,
  OwnedRuntimeCollectionsServiceDeps,
  ReconcileCharacterCollectionsInput
} from './owned-collections/service.js';
export type { CharacterOwnerRef, OwnedItemInstance } from './owned-collections/types.js';
export type {
  ActorsSystem,
  AdvancementDerivedActorStateContract,
  AdvancementDerivedStateCompileInput,
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProvider,
  AdvancementDerivedStateProviderRegistry,
  AdvancementDerivedStateSystem,
  CombatantRemoval,
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionItemView,
  DerivedRuntimeCollectionsView,
  OwnedRuntimeCollectionsLookup,
  ProviderAdvancementTrackView,
  ProviderAdvancementView,
  RegisteredAdvancementDerivedStateProvider
} from './ports.js';
export { runtimeSubjectKindSchema, runtimeSubjectRefSchema } from './runtime-subject.js';
export type { RuntimeSubjectRef } from './runtime-subject.js';
export type { RuntimeSubjectSheet, RuntimeSubjectSheets } from './runtime-subject-sheets.js';
export type { CharacterEffectExpiry } from './state/character-effect-expiry.js';
export type {
  CharacterReconciliationRecorder,
  CharacterReconciliationRecorderDeps,
  RecordCharacterReconciliationInput
} from './state/character-reconciliation-recorder.js';
export { loadCharacterStateDefinitions } from './state/definition-loader.js';
export type {
  ApplyEffectInput,
  ApplyEffectResult,
  EffectExpiryContext,
  EffectExpiryEvaluation,
  EffectStateService,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  RemoveEffectInput,
  RuntimeDuration
} from './state/effect-state-service.js';
export type {
  CharacterStateProjectionService,
  CharacterStateProjectionServiceDeps,
  CharacterStateReconciliation,
  ReconcileCharacterStateInput
} from './state/projection-service.js';
export type {
  ApplyRecoveryInput,
  RecoveryApplicationResult,
  RecoveryContext,
  RecoveryServiceDeps,
  RecoveryStateService
} from './state/recovery-service.js';
export type {
  ResourceAmountChangeInput,
  ResourceMutationResult,
  ResourceStateService,
  SetResourceValueInput
} from './state/resource-state-service.js';
export type {
  CreateRuntimeSubjectEffectInput,
  RuntimeSubjectEffectRepository,
  RuntimeSubjectEffectStateRow,
  RuntimeSubjectEffectStatus,
  UpdateRuntimeSubjectEffectDurationInput,
  UpdateRuntimeSubjectEffectStatusInput
} from './state/runtime-subject-effect-repository.js';
export type {
  RuntimeSubjectResourceRepository,
  RuntimeSubjectResourceStateRow,
  UpsertRuntimeSubjectResourceInput
} from './state/runtime-subject-resource-repository.js';
export type { EffectsDocument, ResourcesDocument } from './state/types.js';
