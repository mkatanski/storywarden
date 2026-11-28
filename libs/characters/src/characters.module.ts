import { Module } from '@nestjs/common';
import { AuditModule } from '@storywarden/audit';
import { RulesModule } from '@storywarden/rules';
import { AdvancementDerivedStateService } from './application/advancement/advancement-derived-state.service';
import { CharacterCreationService } from './application/characters/character-creation.service';
import { CharacterScope } from './application/characters/character-scope';
import { CharacterService } from './application/characters/character.service';
import { CompendiumBlueprints } from './application/encounter-entities/compendium-blueprints';
import { EntityInstantiationService } from './application/encounter-entities/entity-instantiation.service';
import { AdvancementGrantedPowers } from './application/owned-collections/advancement-granted-powers';
import { OwnedCollectionLegality } from './application/owned-collections/owned-collection-legality';
import { OwnedRuntimeCollectionsService } from './application/owned-collections/owned-runtime-collections.service';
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
import { RuntimeSubjectSheets } from './application/runtime-subject-sheets';
import { CharacterEffectExpiry } from './application/state/character-effect-expiry';
import { CharacterReconciliationRecorder } from './application/state/character-reconciliation-recorder';
import { CharacterStateProjectionService } from './application/state/character-state-projection.service';
import { EffectStateService } from './application/state/effect-state.service';
import { RecoveryStateService } from './application/state/recovery-state.service';
import { ResourceStateService } from './application/state/resource-state.service';
import { FileSystemCharacterCreationConfigs } from './infrastructure/file-system-character-creation-configs';
import { FileSystemCharacterSchemas } from './infrastructure/file-system-character-schemas';
import { FileSystemCharacterSheetFiles } from './infrastructure/file-system-character-sheet-files';
import { SqliteCharacterDerivedStateRepository } from './infrastructure/persistence/sqlite-character-derived-state.repository';
import { SqliteCharacterRepository } from './infrastructure/persistence/sqlite-character.repository';
import { SqliteEncounterEntityRepository } from './infrastructure/persistence/sqlite-encounter-entity.repository';
import { SqliteOwnedItemRepository } from './infrastructure/persistence/sqlite-owned-item.repository';
import { SqlitePreparedPowerRepository } from './infrastructure/persistence/sqlite-prepared-power.repository';
import { SqliteRuntimeSubjectEffectRepository } from './infrastructure/persistence/sqlite-runtime-subject-effect.repository';
import { SqliteRuntimeSubjectResourceRepository } from './infrastructure/persistence/sqlite-runtime-subject-resource.repository';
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
 * the campaign or session of each call. It injects four ports other contexts implement, which the
 * application binds: `CharactersSystemSource`, `AdvancementProviders` and `CharacterRulesLookups`
 * (game-systems) and `CombatantRemoval` (combat).
 */
@Module({
  // The reconciliation recorder appends to the event log; encounter blueprints come from the
  // rules pack's compendium.
  imports: [AuditModule, RulesModule],
  providers: [
    { provide: CharacterRepository, useClass: SqliteCharacterRepository },
    { provide: CharacterDerivedStateRepository, useClass: SqliteCharacterDerivedStateRepository },
    { provide: EncounterEntityRepository, useClass: SqliteEncounterEntityRepository },
    { provide: OwnedItemRepository, useClass: SqliteOwnedItemRepository },
    { provide: PreparedPowerRepository, useClass: SqlitePreparedPowerRepository },
    { provide: RuntimeSubjectEffectRepository, useClass: SqliteRuntimeSubjectEffectRepository },
    { provide: RuntimeSubjectResourceRepository, useClass: SqliteRuntimeSubjectResourceRepository },
    { provide: CharacterSchemas, useClass: FileSystemCharacterSchemas },
    { provide: CharacterCreationConfigs, useClass: FileSystemCharacterCreationConfigs },
    { provide: CharacterSheetFiles, useClass: FileSystemCharacterSheetFiles },
    CharacterScope,
    AdvancementDerivedStateService,
    CharacterStateProjectionService,
    ResourceStateService,
    EffectStateService,
    RecoveryStateService,
    CharacterEffectExpiry,
    CharacterReconciliationRecorder,
    AdvancementGrantedPowers,
    OwnedCollectionLegality,
    OwnedRuntimeCollectionsService,
    CompendiumBlueprints,
    EntityInstantiationService,
    RuntimeSubjectSheets,
    CharacterService,
    CharacterCreationService,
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
    ResourceStateService,
    EffectStateService,
    RecoveryStateService,
    CharacterEffectExpiry,
    CharacterReconciliationRecorder,
    OwnedRuntimeCollectionsService,
    EntityInstantiationService,
    RuntimeSubjectSheets,
    CharacterService,
    CharacterCreationService,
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
