import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { RulesModule } from '@storywarden/rules';
import { AdvancementDerivedStateService } from './application/advancement/advancement-derived-state.service';
import { CampaignSheets } from './application/characters/campaign-sheets';
import { CharacterProjections } from './application/characters/character-projections';
import { DerivedStateCompiler } from './application/characters/derived-state-compiler';
import { NewCharacters } from './application/characters/new-characters';
import { RuntimeCollectionSeeder } from './application/characters/runtime-collection-seeder';
import { AnswerCreationStepHandler } from './application/commands/answer-creation-step.handler';
import { CreateCharacterHandler } from './application/commands/create-character.handler';
import { ExportCharacterHandler } from './application/commands/export-character.handler';
import { ImportCharacterHandler } from './application/commands/import-character.handler';
import { ReconcileCharactersHandler } from './application/commands/reconcile-characters.handler';
import { ReloadCharacterHandler } from './application/commands/reload-character.handler';
import { StartCharacterDraftHandler } from './application/commands/start-character-draft.handler';
import { ApplyEffectHandler } from './application/commands/apply-effect.handler';
import { ApplyRecoveryHandler } from './application/commands/apply-recovery.handler';
import { ExpireEffectsHandler } from './application/commands/expire-effects.handler';
import { RemoveEffectHandler } from './application/commands/remove-effect.handler';
import { RestoreResourceHandler } from './application/commands/restore-resource.handler';
import { SetResourceValueHandler } from './application/commands/set-resource-value.handler';
import { SpendResourceHandler } from './application/commands/spend-resource.handler';
import { CollectionChanges } from './application/commands/collection-changes';
import { GrantOwnedItemHandler } from './application/commands/grant-owned-item.handler';
import { InstantiateEncounterEntityHandler } from './application/commands/instantiate-encounter-entity.handler';
import { PreparePowerHandler } from './application/commands/prepare-power.handler';
import { RemoveEncounterEntityHandler } from './application/commands/remove-encounter-entity.handler';
import { SetOwnedItemLocationHandler } from './application/commands/set-owned-item-location.handler';
import { UnpreparePowerHandler } from './application/commands/unprepare-power.handler';
import { CharacterScope } from './application/characters/character-scope';
import { CompendiumBlueprints } from './application/encounter-entities/compendium-blueprints';
import { AdvancementGrantedPowers } from './application/owned-collections/advancement-granted-powers';
import { CharacterCollectionRules } from './application/owned-collections/character-collection-rules';
import { OwnedCollections } from './application/owned-collections/owned-collections';
import { OwnedCollectionRepository } from './application/ports/owned-collection.repository';
import { CharacterCreationConfigs } from './application/ports/character-creation-configs.port';
import { CharacterDerivedStateRepository } from './application/ports/character-derived-state.repository';
import { CharacterRepository } from './application/ports/character.repository';
import { CharacterSchemas } from './application/ports/character-schemas.port';
import { CharacterSheetFiles } from './application/ports/character-sheet-files.port';
import { EncounterEntityRepository } from './application/ports/encounter-entity.repository';
import { OwnedItemRepository } from './application/ports/owned-item.repository';
import { PreparedPowerRepository } from './application/ports/prepared-power.repository';
import { RuntimeSubjectEffectRepository } from './application/ports/runtime-subject-effect.repository';
import { RuntimeSubjectResourceRepository } from './application/ports/runtime-subject-resource.repository';
import { RuntimeSubjectStateRepository } from './application/ports/runtime-subject-state.repository';
import { EvaluateEffectExpiryHandler } from './application/queries/evaluate-effect-expiry.handler';
import { GetRuntimeStateHandler } from './application/queries/get-runtime-state.handler';
import { GetPowerStateHandler } from './application/queries/get-power-state.handler';
import { ListCharacterTemplatesHandler } from './application/queries/list-character-templates.handler';
import { ListCharactersHandler } from './application/queries/list-characters.handler';
import { ListOwnedItemsHandler } from './application/queries/list-owned-items.handler';
import { EncounterEntityDerivedCaches } from './application/encounter-entities/encounter-entity-derived-caches';
import { EncounterEntityScope } from './application/encounter-entities/encounter-entity-scope';
import { RuntimeSubjectScope } from './application/runtime-subject-scope';
import { RuntimeSubjectSheets } from './application/runtime-subject-sheets';
import { CharacterEffectExpiry } from './application/state/character-effect-expiry';
import { CharacterReconciliationRecorder } from './application/state/character-reconciliation-recorder';
import { CharacterStateProjectionService } from './application/state/character-state-projection.service';
import { RecoveryStateService } from './application/state/recovery-state.service';
import { FileSystemCharacterCreationConfigs } from './infrastructure/file-system-character-creation-configs';
import { FileSystemCharacterSchemas } from './infrastructure/file-system-character-schemas';
import { FileSystemCharacterSheetFiles } from './infrastructure/file-system-character-sheet-files';
import { DrizzleCharacterDerivedStateRepository } from './infrastructure/persistence/drizzle-character-derived-state.repository';
import { DrizzleCharacterRepository } from './infrastructure/persistence/drizzle-character.repository';
import { DrizzleEncounterEntityRepository } from './infrastructure/persistence/drizzle-encounter-entity.repository';
import { DrizzleOwnedCollectionRepository } from './infrastructure/persistence/drizzle-owned-collection.repository';
import { DrizzleOwnedItemRepository } from './infrastructure/persistence/drizzle-owned-item.repository';
import { DrizzlePreparedPowerRepository } from './infrastructure/persistence/drizzle-prepared-power.repository';
import { DrizzleRuntimeSubjectEffectRepository } from './infrastructure/persistence/drizzle-runtime-subject-effect.repository';
import { DrizzleRuntimeSubjectResourceRepository } from './infrastructure/persistence/drizzle-runtime-subject-resource.repository';
import { DrizzleRuntimeSubjectStateRepository } from './infrastructure/persistence/drizzle-runtime-subject-state.repository';
import { CharacterTools } from './presenters/mcp/character.tools';
import { EffectTools } from './presenters/mcp/effect.tools';
import { EncounterEntityTools } from './presenters/mcp/encounter-entity.tools';
import { OwnedItemTools } from './presenters/mcp/owned-item.tools';
import { PowerTools } from './presenters/mcp/power.tools';
import { RecoveryTools } from './presenters/mcp/recovery.tools';
import { RuntimeStateTools } from './presenters/mcp/runtime-state.tools';

/**
 * The characters context: every campaign's characters, their creation, YAML sheets and derived
 * state, the runtime resources, effects and recoveries of every runtime subject, owned items and
 * prepared powers, and encounter entities; and their tools. Its services are singletons that take
 * the campaign or session of each call. Each change of a character, of a subject's resources and
 * effects, of an owned collection or of an encounter entity is a command, and each read of them a
 * query, whose handlers the buses of the root
 * module's `CqrsModule` find here. It injects five ports other contexts implement, which the application
 * binds: `CharactersSystemSource`, `AdvancementProviders` and `CharacterRulesLookups`
 * (game-systems), and `CombatantRemoval` and `SessionEncounters` (combat).
 */
@Module({
  // The reconciliation recorder appends to the event log; encounter blueprints come from the
  // rules pack's compendium.
  imports: [AuditModule, RulesModule],
  providers: [
    { provide: CharacterRepository, useClass: DrizzleCharacterRepository },
    { provide: CharacterDerivedStateRepository, useClass: DrizzleCharacterDerivedStateRepository },
    { provide: EncounterEntityRepository, useClass: DrizzleEncounterEntityRepository },
    { provide: OwnedItemRepository, useClass: DrizzleOwnedItemRepository },
    { provide: PreparedPowerRepository, useClass: DrizzlePreparedPowerRepository },
    { provide: OwnedCollectionRepository, useClass: DrizzleOwnedCollectionRepository },
    { provide: RuntimeSubjectEffectRepository, useClass: DrizzleRuntimeSubjectEffectRepository },
    {
      provide: RuntimeSubjectResourceRepository,
      useClass: DrizzleRuntimeSubjectResourceRepository
    },
    { provide: RuntimeSubjectStateRepository, useClass: DrizzleRuntimeSubjectStateRepository },
    { provide: CharacterSchemas, useClass: FileSystemCharacterSchemas },
    { provide: CharacterCreationConfigs, useClass: FileSystemCharacterCreationConfigs },
    { provide: CharacterSheetFiles, useClass: FileSystemCharacterSheetFiles },
    CharacterScope,
    AdvancementDerivedStateService,
    CharacterStateProjectionService,
    RecoveryStateService,
    CharacterEffectExpiry,
    CharacterReconciliationRecorder,
    GetRuntimeStateHandler,
    EvaluateEffectExpiryHandler,
    SpendResourceHandler,
    RestoreResourceHandler,
    SetResourceValueHandler,
    ApplyEffectHandler,
    RemoveEffectHandler,
    ExpireEffectsHandler,
    ApplyRecoveryHandler,
    AdvancementGrantedPowers,
    CharacterCollectionRules,
    OwnedCollections,
    CompendiumBlueprints,
    EncounterEntityScope,
    EncounterEntityDerivedCaches,
    RuntimeSubjectScope,
    RuntimeSubjectSheets,
    DerivedStateCompiler,
    RuntimeCollectionSeeder,
    NewCharacters,
    CampaignSheets,
    CharacterProjections,
    ListCharactersHandler,
    ListCharacterTemplatesHandler,
    ImportCharacterHandler,
    CreateCharacterHandler,
    ExportCharacterHandler,
    ReloadCharacterHandler,
    ReconcileCharactersHandler,
    StartCharacterDraftHandler,
    AnswerCreationStepHandler,
    CollectionChanges,
    ListOwnedItemsHandler,
    GetPowerStateHandler,
    GrantOwnedItemHandler,
    SetOwnedItemLocationHandler,
    PreparePowerHandler,
    UnpreparePowerHandler,
    InstantiateEncounterEntityHandler,
    RemoveEncounterEntityHandler,
    CharacterTools,
    OwnedItemTools,
    PowerTools,
    EncounterEntityTools,
    RuntimeStateTools,
    EffectTools,
    RecoveryTools
  ],
  exports: [
    CharacterRepository,
    RuntimeSubjectEffectRepository,
    RuntimeSubjectResourceRepository,
    CharacterScope,
    AdvancementDerivedStateService,
    CharacterStateProjectionService,
    RecoveryStateService,
    CharacterEffectExpiry,
    CharacterReconciliationRecorder,
    RuntimeSubjectScope,
    RuntimeSubjectSheets,
    CharacterTools,
    OwnedItemTools,
    PowerTools,
    EncounterEntityTools,
    RuntimeStateTools,
    EffectTools,
    RecoveryTools
  ]
})
export class CharactersModule {}
