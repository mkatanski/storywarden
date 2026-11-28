// Public API of the characters library. Code outside libs/characters/ imports only from here.
// It exports the modules, the interfaces, ports and data types, the service classes as types,
// functions, and the tool classes that play's tools module builds. Only the modules construct the
// other classes, so no `Sqlite*` class is exported; specs import them from the `testing` entry
// point.
export { ActorsCampaignModule } from './characters-campaign.module';
export type { ActorsCampaignModuleDeps, ActorsCampaignScope } from './characters-campaign.module';
export { ActorsModule } from './characters.module';
export { ActorsSessionModule } from './characters-session.module';
export type { ActorsSessionScope } from './characters-session.module';
export type {
  CharacterDerivedStateRecord,
  CharacterDerivedStateRepository
} from './infrastructure/persistence/sqlite-character-derived-state.repository';
export { AdvancementProviders } from './application/ports/advancement-providers.port';
export {
  createDefaultAdvancementLookup,
  hasAdvancementDerivedStateProvider,
  resolveAdvancementDerivedStateProviderFrom,
  withLookupCheck
} from './application/advancement/provider-registry';
export { rebuildCharacterDerivedStateIfStale } from './application/advancement/runtime-repair';
export { assertAdvancementDerivedStateLookupConfigured } from './application/advancement/advancement-derived-state.service';
export type {
  AdvancementDerivedStateService,
  AdvancementDerivedStateServiceDeps,
  CompileCharacterDerivedStateInput
} from './application/advancement/advancement-derived-state.service';
export {
  advancementDerivedActorStateConfigSchema,
  advancementStateSchema
} from './domain/advancement.types';
export type {
  AdvancementDerivedActorStateConfig,
  AdvancementState
} from './domain/advancement.types';
export type { CharacterScope } from './application/characters/character-scope';
export type {
  CharacterRepository,
  StoredRuntimeCharacter,
  UpsertRuntimeCharacterInput
} from './infrastructure/persistence/sqlite-character.repository';
export { CreationStepHasNoOptionsError } from './domain/creation-step-has-no-options.error';
export { creationConfigSchema } from './application/characters/character-creation.service';
export type {
  CharacterCreationService,
  CharacterCreationSuggestion,
  SuggestCharacterCreation
} from './application/characters/character-creation.service';
export type { CharacterCreationDraft } from './domain/character-creation.types';
export { createCharacterSchemaValidator } from './infrastructure/character-schema-validator';
export type { CharacterSchemaValidator } from './infrastructure/character-schema-validator';
export { isCharacterInScope } from './domain/scope-coordinates';
export type { ScopeCoordinates } from './domain/scope-coordinates';
export type {
  CharacterService,
  CharacterServiceDeps
} from './application/characters/character.service';
export type { CharacterSummary } from './domain/character.types';
export type { CompendiumBlueprints } from './application/encounter-entities/compendium-blueprints';
export type {
  CreateEncounterEntityInput,
  EncounterEntityRepository
} from './infrastructure/persistence/sqlite-encounter-entity.repository';
export type {
  EncounterEntitySeeder,
  EntityInstantiationService,
  EntityInstantiationServiceDeps,
  InstantiateEncounterEntityInput,
  RemoveEncounterEntityInput
} from './application/encounter-entities/entity-instantiation.service';
export type { EncounterBlueprint } from './domain/encounter-entity.types';
export type {
  ItemLocationChange,
  OwnedCollectionLegality,
  PowerPreparation
} from './application/owned-collections/owned-collection-legality';
export type { AdvancementGrantedPowers } from './application/owned-collections/advancement-granted-powers';
export type {
  CreateOwnedItemInput,
  OwnedItemRepository,
  UpdateOwnedItemLocationInput
} from './infrastructure/persistence/sqlite-owned-item.repository';
export type {
  CreatePreparedPowerInput,
  PreparedPowerRepository
} from './infrastructure/persistence/sqlite-prepared-power.repository';
export type {
  CharacterCollectionsReconciliation,
  IllegalItemAssignment,
  OwnedRuntimeCollectionsService,
  OwnedRuntimeCollectionsServiceDeps,
  ReconcileCharacterCollectionsInput
} from './application/owned-collections/owned-runtime-collections.service';
export type { CharacterOwnerRef, OwnedItemInstance } from './domain/owned-collection.types';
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
} from './application/ports/characters.ports';
export type {
  RuntimeSubjectSheet,
  RuntimeSubjectSheets
} from './application/runtime-subject-sheets';
export type { CharacterEffectExpiry } from './application/state/character-effect-expiry';
export type {
  CharacterReconciliationRecorder,
  CharacterReconciliationRecorderDeps,
  RecordCharacterReconciliationInput
} from './application/state/character-reconciliation-recorder';
export { loadCharacterStateDefinitions } from './infrastructure/character-state-definitions.loader';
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
} from './application/state/effect-state.service';
export type {
  CharacterStateProjectionService,
  CharacterStateProjectionServiceDeps,
  CharacterStateReconciliation,
  ReconcileCharacterStateInput
} from './application/state/character-state-projection.service';
export type {
  ApplyRecoveryInput,
  RecoveryApplicationResult,
  RecoveryContext,
  RecoveryServiceDeps,
  RecoveryStateService
} from './application/state/recovery-state.service';
export type {
  ResourceAmountChangeInput,
  ResourceMutationResult,
  ResourceStateService,
  SetResourceValueInput
} from './application/state/resource-state.service';
export type {
  CreateRuntimeSubjectEffectInput,
  RuntimeSubjectEffectRepository,
  RuntimeSubjectEffectStateRow,
  RuntimeSubjectEffectStatus,
  UpdateRuntimeSubjectEffectDurationInput,
  UpdateRuntimeSubjectEffectStatusInput
} from './infrastructure/persistence/sqlite-runtime-subject-effect.repository';
export type {
  RuntimeSubjectResourceRepository,
  RuntimeSubjectResourceStateRow,
  UpsertRuntimeSubjectResourceInput
} from './infrastructure/persistence/sqlite-runtime-subject-resource.repository';
export type { EffectsDocument, ResourcesDocument } from './domain/character-state.types';
export { CharacterTools } from './presenters/mcp/character.tools';
export { EffectTools } from './presenters/mcp/effect.tools';
export { EncounterEntityTools } from './presenters/mcp/encounter-entity.tools';
export type { OwnedItemToolsDeps } from './presenters/mcp/owned-item.tools';
export { OwnedItemTools } from './presenters/mcp/owned-item.tools';
export type { PowerToolsDeps } from './presenters/mcp/power.tools';
export { PowerTools } from './presenters/mcp/power.tools';
export { RecoveryTools } from './presenters/mcp/recovery.tools';
export { RuntimeStateTools } from './presenters/mcp/runtime-state.tools';
