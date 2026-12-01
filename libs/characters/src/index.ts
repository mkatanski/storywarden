// Public API of the characters library. Code outside libs/characters/ imports only from here.
// It exports the Nest module, its ports and injectable services as values (Nest injects them by
// class), the commands other projects dispatch, the interfaces and data types, functions, and the
// tool classes, providers of the module that play registers. Specs import the `Drizzle*` adapters
// from the `testing` entry point.
export { CharactersModule } from './characters.module';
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
export type {
  AdvancementCompendium,
  AdvancementCompendiumRecord,
  AdvancementDerivedStateCompileInput,
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProvider,
  AdvancementDerivedStateProviderRegistry,
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionItemView,
  DerivedRuntimeCollectionsView,
  EncounterEntityDerivedCacheInput,
  OwnedCollectionRulesInput,
  ProviderAdvancementTrackView,
  ProviderAdvancementView,
  RegisteredAdvancementDerivedStateProvider
} from './application/ports/advancement-providers.port';
export { CharacterRulesLookups } from './application/ports/character-rules-lookups.port';
export { CharactersSystemSource } from './application/ports/characters-system-source.port';
export type {
  AdvancementDerivedActorStateContract,
  AdvancementDerivedStateSystem,
  CharactersSystem
} from './application/ports/characters-system-source.port';
export { CombatantRemoval } from './application/ports/combatant-removal.port';
export { SessionEncounters } from './application/ports/session-encounters.port';
export type { StartedEncounter } from './application/ports/session-encounters.port';
export {
  createAdvancementLookup,
  hasAdvancementDerivedStateProvider,
  resolveAdvancementDerivedStateProviderFrom,
  withLookupCheck
} from './application/advancement/provider-registry';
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
export type { NewCharacterResult } from './application/characters/new-characters';
export type { ReloadCharacterResult } from './application/characters/campaign-sheets';
export { AnswerCreationStepCommand } from './application/commands/answer-creation-step.command';
export { CreateCharacterCommand } from './application/commands/create-character.command';
export { ExportCharacterCommand } from './application/commands/export-character.command';
export { ImportCharacterCommand } from './application/commands/import-character.command';
export { ReconcileCharactersCommand } from './application/commands/reconcile-characters.command';
export { ReloadCharacterCommand } from './application/commands/reload-character.command';
export type { SheetRequester } from './application/commands/sheet-requester';
export { StartCharacterDraftCommand } from './application/commands/start-character-draft.command';
export type { SuggestCharacterCreation } from './application/commands/start-character-draft.command';
export { ListCharactersQuery } from './application/queries/list-characters.query';
export { ListCharacterTemplatesQuery } from './application/queries/list-character-templates.query';
export { CharacterTemplateNotFoundError } from './domain/character-template-not-found.error';
export { creationConfigSchema } from './domain/character-creation.types';
export type {
  CharacterCreationDraft,
  CreationConfig,
  CreationOptionView
} from './domain/character-creation.types';
export type { CharacterCreationSuggestion } from './domain/character-creation';
export { createCharacterSchemaValidator } from './infrastructure/character-schema-validator';
export type { CharacterSchemaValidator } from './infrastructure/character-schema-validator';
export type { CharacterSheetValidator } from './application/ports/character-schemas.port';
export { isCharacterInScope } from './domain/scope-coordinates';
export type { ScopeCoordinates } from './domain/scope-coordinates';
export type {
  CharacterIdRow,
  CharacterSummary,
  CharacterTemplateListing,
  CharacterTemplateSummary,
  UnreadableCharacterTemplate,
  RuntimeCharacterRecord,
  StoredRuntimeCharacter
} from './domain/character.types';
export { InstantiateEncounterEntityCommand } from './application/commands/instantiate-encounter-entity.command';
export type { InstantiateEncounterEntityInput } from './application/commands/instantiate-encounter-entity.command';
export { RemoveEncounterEntityCommand } from './application/commands/remove-encounter-entity.command';
export type {
  EncounterEntityRemoval,
  RemoveEncounterEntityInput
} from './application/commands/remove-encounter-entity.command';
export type { EncounterBlueprint } from './domain/encounter-entity.types';
export { GrantOwnedItemCommand } from './application/commands/grant-owned-item.command';
export { PreparePowerCommand } from './application/commands/prepare-power.command';
export { SetOwnedItemLocationCommand } from './application/commands/set-owned-item-location.command';
export { UnpreparePowerCommand } from './application/commands/unprepare-power.command';
export { GetPowerStateQuery } from './application/queries/get-power-state.query';
export { ListOwnedItemsQuery } from './application/queries/list-owned-items.query';
export type { OwnedCollections } from './application/owned-collections/owned-collections';
export type { ReconcileCharacterCollectionsInput } from './application/owned-collections/owned-collections';
export type {
  CharacterCollectionsReconciliation,
  CharacterOwnerRef,
  GrantOwnedItemInput,
  ItemMovedToCarried,
  OwnedItemInstance,
  PowerOfOwnerInput,
  PowerStateView,
  PreparedPowerState,
  RemovedPreparedPower,
  SetOwnedItemLocationInput
} from './domain/owned-collection.types';
export type { OwnedCollectionRules, OwnedItemPlacement } from './domain/owned-collection-rules';
export { RuntimeSubjectScope } from './application/runtime-subject-scope';
export { RuntimeSubjectSheets } from './application/runtime-subject-sheets';
export type { RuntimeSubjectSheet } from './application/runtime-subject-sheets';
export { CharacterEffectExpiry } from './application/state/character-effect-expiry';
export { CharacterReconciliationRecorder } from './application/state/character-reconciliation-recorder';
export type { RecordCharacterReconciliationInput } from './application/state/character-reconciliation-recorder';
export { loadCharacterStateDefinitions } from './infrastructure/character-state-definitions.loader';
export { CharacterStateProjectionService } from './application/state/character-state-projection.service';
export type {
  CharacterStateReconciliation,
  ReconcileCharacterStateInput
} from './application/state/character-state-projection.service';
export { RecoveryStateService } from './application/state/recovery-state.service';
export { ApplyEffectCommand } from './application/commands/apply-effect.command';
export { ApplyRecoveryCommand } from './application/commands/apply-recovery.command';
export { RemoveEffectCommand } from './application/commands/remove-effect.command';
export { RestoreResourceCommand } from './application/commands/restore-resource.command';
export { SetResourceValueCommand } from './application/commands/set-resource-value.command';
export { SpendResourceCommand } from './application/commands/spend-resource.command';
export type {
  ApplyEffectInput,
  ApplyEffectResult,
  ApplyRecoveryInput,
  EffectExpiryContext,
  EffectExpiryEvaluation,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  ExpireEffectsResult,
  RecoveryApplicationResult,
  RemoveEffectInput,
  RemoveEffectResult,
  ResourceAmountChangeInput,
  ResourceMutationResult,
  RuntimeDuration,
  RuntimeSubjectEffectStateRow,
  RuntimeSubjectEffectStatus,
  RuntimeSubjectResourceStateRow,
  SetResourceValueInput
} from './domain/runtime-subject-state.types';
export type { EffectsDocument, ResourcesDocument } from './domain/character-state.types';
export { CharacterTools } from './presenters/mcp/character.tools';
export { EffectTools } from './presenters/mcp/effect.tools';
export { EncounterEntityTools } from './presenters/mcp/encounter-entity.tools';
export { OwnedItemTools } from './presenters/mcp/owned-item.tools';
export { PowerTools } from './presenters/mcp/power.tools';
export { RecoveryTools } from './presenters/mcp/recovery.tools';
export { RuntimeStateTools } from './presenters/mcp/runtime-state.tools';
