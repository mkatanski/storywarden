// Public API of the actors domain. Code outside src/domains/actors/ imports only from here.
// Until SW-66 adds the actors modules, it also exports as values the classes that
// src/composition/ constructs, the `Sqlite*` repositories included.
export { SqliteCharacterDerivedStateRepository } from './advancement/character-derived-state-repository.js';
export type {
  CharacterDerivedStateRecord,
  CharacterDerivedStateRepository
} from './advancement/character-derived-state-repository.js';
export {
  hasAdvancementDerivedStateProvider,
  resolveAdvancementDerivedStateProviderFrom,
  withLookupCheck
} from './advancement/provider-registry.js';
export { rebuildCharacterDerivedStateIfStale } from './advancement/runtime-repair.js';
export {
  AdvancementDerivedStateService,
  assertAdvancementDerivedStateLookupConfigured
} from './advancement/service.js';
export type {
  AdvancementDerivedStateServiceDeps,
  CompileCharacterDerivedStateInput
} from './advancement/service.js';
export {
  advancementDerivedActorStateConfigSchema,
  advancementStateSchema
} from './advancement/types.js';
export type {
  AdvancementDerivedActorStateConfig,
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProvider,
  AdvancementDerivedStateProviderRegistry,
  AdvancementState,
  DerivedRuntimeCollectionsView,
  ProviderAdvancementView,
  RegisteredAdvancementDerivedStateProvider
} from './advancement/types.js';
export { SqliteCharacterRepository } from './characters/character-repository.js';
export type {
  CharacterRepository,
  StoredRuntimeCharacter,
  UpsertRuntimeCharacterInput
} from './characters/character-repository.js';
export { CreationStepHasNoOptionsError } from './characters/creation-errors.js';
export {
  CharacterCreationService,
  creationConfigSchema,
  loadCharacterCreationConfig
} from './characters/creation-service.js';
export type { CharacterCreationDraft } from './characters/creation-types.js';
export { createCharacterSchemaValidator } from './characters/schema-validator.js';
export type { CharacterSchemaValidator } from './characters/schema-validator.js';
export { isCharacterInScope } from './characters/scope.js';
export type { ScopeCoordinates } from './characters/scope.js';
export { CharacterService } from './characters/service.js';
export type { CharacterServiceDeps } from './characters/service.js';
export type { CharacterSummary } from './characters/types.js';
export { SqliteEncounterEntityRepository } from './encounter-entities/encounter-entity-repository.js';
export type {
  CreateEncounterEntityInput,
  EncounterEntityRepository
} from './encounter-entities/encounter-entity-repository.js';
export { EntityInstantiationService } from './encounter-entities/service.js';
export type {
  EntityInstantiationServiceDeps,
  InstantiateEncounterEntityInput,
  RemoveEncounterEntityInput
} from './encounter-entities/service.js';
export { SqliteOwnedItemRepository } from './owned-collections/owned-item-repository.js';
export type {
  CreateOwnedItemInput,
  OwnedItemRepository,
  UpdateOwnedItemLocationInput
} from './owned-collections/owned-item-repository.js';
export { SqlitePreparedPowerRepository } from './owned-collections/prepared-power-repository.js';
export type {
  CreatePreparedPowerInput,
  PreparedPowerRepository
} from './owned-collections/prepared-power-repository.js';
export { OwnedRuntimeCollectionsService } from './owned-collections/service.js';
export type {
  CharacterCollectionsReconciliation,
  IllegalItemAssignment,
  OwnedRuntimeCollectionsServiceDeps,
  ReconcileCharacterCollectionsInput
} from './owned-collections/service.js';
export type { OwnedItemInstance } from './owned-collections/types.js';
export type {
  AdvancementDerivedActorStateContract,
  AdvancementDerivedStateSystem
} from './ports.js';
export { runtimeSubjectKindSchema, runtimeSubjectRefSchema } from './runtime-subject.js';
export type { RuntimeSubjectRef } from './runtime-subject.js';
export { loadCharacterStateDefinitions } from './state/definition-loader.js';
export { EffectStateService } from './state/effect-state-service.js';
export type {
  ApplyEffectInput,
  ApplyEffectResult,
  EffectExpiryContext,
  EffectExpiryEvaluation,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  RemoveEffectInput,
  RuntimeDuration
} from './state/effect-state-service.js';
export { CharacterStateProjectionService } from './state/projection-service.js';
export type {
  CharacterStateProjectionServiceDeps,
  CharacterStateReconciliation,
  ReconcileCharacterStateInput
} from './state/projection-service.js';
export { RecoveryStateService } from './state/recovery-service.js';
export type {
  ApplyRecoveryInput,
  RecoveryApplicationResult,
  RecoveryContext,
  RecoveryServiceDeps
} from './state/recovery-service.js';
export { ResourceStateService } from './state/resource-state-service.js';
export type {
  ResourceAmountChangeInput,
  ResourceMutationResult,
  SetResourceValueInput
} from './state/resource-state-service.js';
export { SqliteRuntimeSubjectEffectRepository } from './state/runtime-subject-effect-repository.js';
export type {
  CreateRuntimeSubjectEffectInput,
  RuntimeSubjectEffectRepository,
  RuntimeSubjectEffectStateRow,
  RuntimeSubjectEffectStatus,
  UpdateRuntimeSubjectEffectDurationInput,
  UpdateRuntimeSubjectEffectStatusInput
} from './state/runtime-subject-effect-repository.js';
export { SqliteRuntimeSubjectResourceRepository } from './state/runtime-subject-resource-repository.js';
export type {
  RuntimeSubjectResourceRepository,
  RuntimeSubjectResourceStateRow,
  UpsertRuntimeSubjectResourceInput
} from './state/runtime-subject-resource-repository.js';
export type { EffectsDocument, ResourcesDocument } from './state/types.js';
