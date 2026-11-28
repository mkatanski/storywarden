// Public API of the characters library. Code outside libs/characters/ imports only from here.
// It exports the Nest module, its ports and injectable services as values (Nest injects them by
// class), the interfaces and data types, functions, and the tool classes that play's tools module
// builds. Specs import the `Sqlite*` adapters from the `testing` entry point.
export { CharactersModule } from './characters.module';
export type {
  CharactersCampaignContext,
  CharactersSessionContext
} from './application/characters-context.types';
export { CharacterRepository } from './application/ports/character.repository';
export type { UpsertRuntimeCharacterInput } from './application/ports/character.repository';
export { CharacterDerivedStateRepository } from './application/ports/character-derived-state.repository';
export { EncounterEntityRepository } from './application/ports/encounter-entity.repository';
export type { CreateEncounterEntityInput } from './application/ports/encounter-entity.repository';
export { OwnedItemRepository } from './application/ports/owned-item.repository';
export type {
  CreateOwnedItemInput,
  UpdateOwnedItemLocationInput
} from './application/ports/owned-item.repository';
export { PreparedPowerRepository } from './application/ports/prepared-power.repository';
export type { CreatePreparedPowerInput } from './application/ports/prepared-power.repository';
export { RuntimeSubjectEffectRepository } from './application/ports/runtime-subject-effect.repository';
export type {
  CreateRuntimeSubjectEffectInput,
  UpdateRuntimeSubjectEffectDurationInput,
  UpdateRuntimeSubjectEffectStatusInput
} from './application/ports/runtime-subject-effect.repository';
export { RuntimeSubjectResourceRepository } from './application/ports/runtime-subject-resource.repository';
export type { UpsertRuntimeSubjectResourceInput } from './application/ports/runtime-subject-resource.repository';
export { AdvancementProviders } from './application/ports/advancement-providers.port';
export { CharactersSystemSource } from './application/ports/characters-system-source.port';
export type { CharactersSystem } from './application/ports/characters-system-source.port';
export { CombatantRemoval } from './application/ports/combatant-removal.port';
export { EncounterEntitySeeder } from './application/ports/encounter-entity-seeder.port';
export type {
  AdvancementDerivedActorStateContract,
  AdvancementDerivedStateCompileInput,
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProvider,
  AdvancementDerivedStateProviderRegistry,
  AdvancementDerivedStateSystem,
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionItemView,
  DerivedRuntimeCollectionsView,
  OwnedRuntimeCollectionsLookup,
  ProviderAdvancementTrackView,
  ProviderAdvancementView,
  RegisteredAdvancementDerivedStateProvider
} from './application/ports/characters.ports';
export {
  createDefaultAdvancementLookup,
  hasAdvancementDerivedStateProvider,
  resolveAdvancementDerivedStateProviderFrom,
  withLookupCheck
} from './application/advancement/provider-registry';
export { rebuildCharacterDerivedStateIfStale } from './application/advancement/runtime-repair';
export {
  AdvancementDerivedStateService,
  assertAdvancementDerivedStateLookupConfigured
} from './application/advancement/advancement-derived-state.service';
export type { CompileCharacterDerivedStateInput } from './application/advancement/advancement-derived-state.service';
export {
  advancementDerivedActorStateConfigSchema,
  advancementStateSchema
} from './domain/advancement.types';
export type {
  AdvancementDerivedActorStateConfig,
  AdvancementState,
  CharacterDerivedStateRecord
} from './domain/advancement.types';
export { CharacterScope } from './application/characters/character-scope';
export { CharacterService } from './application/characters/character.service';
export type {
  NewCharacterResult,
  ReloadCharacterResult
} from './application/characters/character-service/types';
export { CreationStepHasNoOptionsError } from './domain/creation-step-has-no-options.error';
export { creationConfigSchema } from './domain/character-creation.types';
export type { CharacterCreationDraft, CreationConfig } from './domain/character-creation.types';
export { CharacterCreationService } from './application/characters/character-creation.service';
export type {
  ApplyCreationChoiceInput,
  ApplyCreationValueInput,
  CharacterCreationSuggestion,
  SuggestCharacterCreation
} from './application/characters/character-creation.service';
export { createCharacterSchemaValidator } from './infrastructure/character-schema-validator';
export type { CharacterSchemaValidator } from './infrastructure/character-schema-validator';
export type { CharacterSheetValidator } from './application/ports/character-schemas.port';
export { isCharacterInScope } from './domain/scope-coordinates';
export type { ScopeCoordinates } from './domain/scope-coordinates';
export type {
  CharacterIdRow,
  CharacterSummary,
  RuntimeCharacterRecord,
  StoredRuntimeCharacter
} from './domain/character.types';
export { EntityInstantiationService } from './application/encounter-entities/entity-instantiation.service';
export type {
  InstantiateEncounterEntityInput,
  RemoveEncounterEntityInput
} from './application/encounter-entities/entity-instantiation.service';
export type { EncounterBlueprint } from './domain/encounter-entity.types';
export type {
  ItemLocationChange,
  PowerPreparation
} from './application/owned-collections/owned-collection-legality';
export { OwnedRuntimeCollectionsService } from './application/owned-collections/owned-runtime-collections.service';
export type {
  CharacterCollectionsReconciliation,
  IllegalItemAssignment,
  ReconcileCharacterCollectionsInput
} from './application/owned-collections/owned-runtime-collections.service';
export type { CharacterOwnerRef, OwnedItemInstance } from './domain/owned-collection.types';
export { RuntimeSubjectSheets } from './application/runtime-subject-sheets';
export type { RuntimeSubjectSheet } from './application/runtime-subject-sheets';
export { CharacterEffectExpiry } from './application/state/character-effect-expiry';
export { CharacterReconciliationRecorder } from './application/state/character-reconciliation-recorder';
export type { RecordCharacterReconciliationInput } from './application/state/character-reconciliation-recorder';
export { loadCharacterStateDefinitions } from './infrastructure/character-state-definitions.loader';
export { EffectStateService } from './application/state/effect-state.service';
export type {
  ApplyEffectInput,
  ApplyEffectResult,
  EffectExpiryContext,
  EffectExpiryEvaluation,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  ExpireEffectsResult,
  RemoveEffectInput,
  RuntimeDuration
} from './application/state/effect-state.service';
export { CharacterStateProjectionService } from './application/state/character-state-projection.service';
export type {
  CharacterStateReconciliation,
  ReconcileCharacterStateInput
} from './application/state/character-state-projection.service';
export { RecoveryStateService } from './application/state/recovery-state.service';
export type {
  ApplyRecoveryInput,
  RecoveryApplicationResult,
  RecoveryContext
} from './application/state/recovery-state.service';
export { ResourceStateService } from './application/state/resource-state.service';
export type {
  ResourceAmountChangeInput,
  ResourceMutationResult,
  SetResourceValueInput
} from './application/state/resource-state.service';
export type {
  RuntimeSubjectEffectStateRow,
  RuntimeSubjectEffectStatus,
  RuntimeSubjectResourceStateRow
} from './domain/runtime-subject-state.types';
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
