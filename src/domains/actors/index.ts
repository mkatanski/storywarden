// Public API of the actors domain. Code outside src/domains/actors/ imports only from here.
export { createCharacterDerivedStateRepository } from './advancement/character-derived-state-repository.js';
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
  assertAdvancementDerivedStateLookupConfigured,
  createAdvancementDerivedStateService
} from './advancement/service.js';
export type {
  AdvancementDerivedStateService,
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
export { createCharacterRepository } from './characters/character-repository.js';
export type {
  CharacterRepository,
  StoredRuntimeCharacter,
  UpsertRuntimeCharacterInput
} from './characters/character-repository.js';
export { CreationStepHasNoOptionsError } from './characters/creation-errors.js';
export {
  createCharacterCreationService,
  creationConfigSchema,
  loadCharacterCreationConfig
} from './characters/creation-service.js';
export type { CharacterCreationService } from './characters/creation-service.js';
export type { CharacterCreationDraft } from './characters/creation-types.js';
export { createCharacterSchemaValidator } from './characters/schema-validator.js';
export type { CharacterSchemaValidator } from './characters/schema-validator.js';
export { isCharacterInScope } from './characters/scope.js';
export type { ScopeCoordinates } from './characters/scope.js';
export { createCharacterService } from './characters/service.js';
export type { CharacterService, CharacterServiceDeps } from './characters/service.js';
export type { CharacterSummary } from './characters/types.js';
export { createEncounterEntityRepository } from './encounter-entities/encounter-entity-repository.js';
export type {
  CreateEncounterEntityInput,
  EncounterEntityRepository
} from './encounter-entities/encounter-entity-repository.js';
export { createEntityInstantiationService } from './encounter-entities/service.js';
export type {
  EntityInstantiationService,
  EntityInstantiationServiceDeps,
  InstantiateEncounterEntityInput,
  RemoveEncounterEntityInput
} from './encounter-entities/service.js';
export { createOwnedItemRepository } from './owned-collections/owned-item-repository.js';
export type {
  CreateOwnedItemInput,
  OwnedItemRepository,
  UpdateOwnedItemLocationInput
} from './owned-collections/owned-item-repository.js';
export { createPreparedPowerRepository } from './owned-collections/prepared-power-repository.js';
export type {
  CreatePreparedPowerInput,
  PreparedPowerRepository
} from './owned-collections/prepared-power-repository.js';
export { createOwnedRuntimeCollectionsService } from './owned-collections/service.js';
export type {
  CharacterCollectionsReconciliation,
  IllegalItemAssignment,
  OwnedRuntimeCollectionsService,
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
export { createEffectStateService } from './state/effect-state-service.js';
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
export { createCharacterStateProjectionService } from './state/projection-service.js';
export type {
  CharacterStateProjectionService,
  CharacterStateProjectionServiceDeps,
  CharacterStateReconciliation,
  ReconcileCharacterStateInput
} from './state/projection-service.js';
export { createRecoveryService } from './state/recovery-service.js';
export type {
  ApplyRecoveryInput,
  RecoveryApplicationResult,
  RecoveryContext,
  RecoveryServiceDeps,
  RecoveryStateService
} from './state/recovery-service.js';
export { createResourceStateService } from './state/resource-state-service.js';
export type {
  ResourceAmountChangeInput,
  ResourceMutationResult,
  ResourceStateService,
  SetResourceValueInput
} from './state/resource-state-service.js';
export { createRuntimeSubjectEffectRepository } from './state/runtime-subject-effect-repository.js';
export type {
  CreateRuntimeSubjectEffectInput,
  RuntimeSubjectEffectRepository,
  RuntimeSubjectEffectStateRow,
  RuntimeSubjectEffectStatus,
  UpdateRuntimeSubjectEffectDurationInput,
  UpdateRuntimeSubjectEffectStatusInput
} from './state/runtime-subject-effect-repository.js';
export { createRuntimeSubjectResourceRepository } from './state/runtime-subject-resource-repository.js';
export type {
  RuntimeSubjectResourceRepository,
  RuntimeSubjectResourceStateRow,
  UpsertRuntimeSubjectResourceInput
} from './state/runtime-subject-resource-repository.js';
export type { EffectsDocument, ResourcesDocument } from './state/types.js';
