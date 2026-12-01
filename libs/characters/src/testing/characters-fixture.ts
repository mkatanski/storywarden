import { CommandBus, CqrsModule, EventBus, type IEvent, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { EventLogRepository } from '@storywarden/audit';
import { DrizzleEventLogRepository } from '@storywarden/audit/testing';
import {
  createDatabase,
  DatabaseOptions,
  runMigrations,
  TransactionRunner,
  type GameDb
} from '@storywarden/core/database';
import {
  drizzleDatabaseOn,
  seedCampaign,
  seedSession,
  transactionRunnerOn
} from '@storywarden/core/testing';
import { DrizzleRulesRepository } from '@storywarden/rules/testing';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { CampaignSheets } from '../application/characters/campaign-sheets';
import { CharacterProjections } from '../application/characters/character-projections';
import { CharacterScope } from '../application/characters/character-scope';
import { DerivedStateCompiler } from '../application/characters/derived-state-compiler';
import { NewCharacters } from '../application/characters/new-characters';
import { AdvancementDerivedStateService } from '../application/advancement/advancement-derived-state.service';
import { AnswerCreationStepHandler } from '../application/commands/answer-creation-step.handler';
import { CreateCharacterHandler } from '../application/commands/create-character.handler';
import { ExportCharacterHandler } from '../application/commands/export-character.handler';
import { ImportCharacterHandler } from '../application/commands/import-character.handler';
import { ReconcileCharactersHandler } from '../application/commands/reconcile-characters.handler';
import { ReloadCharacterHandler } from '../application/commands/reload-character.handler';
import { StartCharacterDraftHandler } from '../application/commands/start-character-draft.handler';
import { ApplyEffectHandler } from '../application/commands/apply-effect.handler';
import { ApplyRecoveryHandler } from '../application/commands/apply-recovery.handler';
import { ExpireEffectsHandler } from '../application/commands/expire-effects.handler';
import { RemoveEffectHandler } from '../application/commands/remove-effect.handler';
import { RestoreResourceHandler } from '../application/commands/restore-resource.handler';
import { SetResourceValueHandler } from '../application/commands/set-resource-value.handler';
import { SpendResourceHandler } from '../application/commands/spend-resource.handler';
import { CollectionChanges } from '../application/commands/collection-changes';
import { GrantOwnedItemHandler } from '../application/commands/grant-owned-item.handler';
import { InstantiateEncounterEntityHandler } from '../application/commands/instantiate-encounter-entity.handler';
import { PreparePowerHandler } from '../application/commands/prepare-power.handler';
import { RemoveEncounterEntityHandler } from '../application/commands/remove-encounter-entity.handler';
import { SetOwnedItemLocationHandler } from '../application/commands/set-owned-item-location.handler';
import { UnpreparePowerHandler } from '../application/commands/unprepare-power.handler';
import { CompendiumBlueprints } from '../application/encounter-entities/compendium-blueprints';
import { EncounterEntityScope } from '../application/encounter-entities/encounter-entity-scope';
import { OwnedCollections } from '../application/owned-collections/owned-collections';
import { EncounterEntityRepository } from '../application/ports/encounter-entity.repository';
import { CharacterCreationConfigs } from '../application/ports/character-creation-configs.port';
import { CharacterRepository } from '../application/ports/character.repository';
import { CharacterRulesLookups } from '../application/ports/character-rules-lookups.port';
import { CharacterSchemas } from '../application/ports/character-schemas.port';
import type { AdvancementProviders } from '../application/ports/advancement-providers.port';
import { CombatantRemoval } from '../application/ports/combatant-removal.port';
import {
  CharactersSystemSource,
  type CharactersSystem
} from '../application/ports/characters-system-source.port';
import { RuntimeSubjectEffectRepository } from '../application/ports/runtime-subject-effect.repository';
import { RuntimeSubjectResourceRepository } from '../application/ports/runtime-subject-resource.repository';
import { RuntimeSubjectStateRepository } from '../application/ports/runtime-subject-state.repository';
import { EvaluateEffectExpiryHandler } from '../application/queries/evaluate-effect-expiry.handler';
import { GetRuntimeStateHandler } from '../application/queries/get-runtime-state.handler';
import { GetPowerStateHandler } from '../application/queries/get-power-state.handler';
import { ListCharactersHandler } from '../application/queries/list-characters.handler';
import { ListOwnedItemsHandler } from '../application/queries/list-owned-items.handler';
import { CharacterEffectExpiry } from '../application/state/character-effect-expiry';
import { CharacterReconciliationRecorder } from '../application/state/character-reconciliation-recorder';
import { CharacterStateProjectionService } from '../application/state/character-state-projection.service';
import { RecoveryStateService } from '../application/state/recovery-state.service';
import { RuntimeSubjectScope } from '../application/runtime-subject-scope';
import { RuntimeSubjectSheets } from '../application/runtime-subject-sheets';
import { CharacterTools } from '../presenters/mcp/character.tools';
import { EffectTools } from '../presenters/mcp/effect.tools';
import { EncounterEntityTools } from '../presenters/mcp/encounter-entity.tools';
import { OwnedItemTools } from '../presenters/mcp/owned-item.tools';
import { PowerTools } from '../presenters/mcp/power.tools';
import { RecoveryTools } from '../presenters/mcp/recovery.tools';
import { RuntimeStateTools } from '../presenters/mcp/runtime-state.tools';
import { createCharacterProviders, type CharacterProviders } from './character-providers';
import { charactersCampaign, charactersSession } from './characters-contexts';
import {
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource,
  type StaticCharacterRules
} from './characters-systems';
import { SeededSessionEncounters } from './seeded-session-encounters';

/** What `openCharacters` builds the handlers over: providers built with `new`, and their ports. */
export type CharactersInputs = {
  providers: CharacterProviders;
  systems: CharactersSystemSource;
  rulesLookups: CharacterRulesLookups;
  eventLog: EventLogRepository;
  transaction: TransactionRunner;
};

/** The characters handlers and tools of a spec, on an initialized testing module. */
export type CharactersFixture = {
  moduleRef: TestingModule;
  commandBus: CommandBus;
  queryBus: QueryBus;
  /** Every event the handlers published, in order. */
  published: IEvent[];
};

const openModules: TestingModule[] = [];
const openDatabases: GameDb[] = [];

/**
 * The characters command and query handlers on the buses of `CqrsModule`, with every characters
 * tool, over the given providers, which a spec reaches through the same instances. The module is initialized, so the buses know the handlers; `closeCharacters`
 * closes it.
 */
export async function openCharacters({
  providers,
  systems,
  rulesLookups,
  eventLog,
  transaction
}: CharactersInputs): Promise<CharactersFixture> {
  const moduleRef = await Test.createTestingModule({
    imports: [CqrsModule.forRoot()],
    providers: [
      { provide: CharacterScope, useValue: providers.characterScope },
      { provide: EncounterEntityScope, useValue: providers.encounterEntityScope },
      { provide: RuntimeSubjectScope, useValue: providers.runtimeSubjectScope },
      { provide: RuntimeSubjectSheets, useValue: providers.subjectSheets },
      { provide: CharacterRepository, useValue: providers.characters },
      { provide: CharactersSystemSource, useValue: systems },
      { provide: CharacterRulesLookups, useValue: rulesLookups },
      { provide: CharacterSchemas, useValue: providers.schemas },
      { provide: CharacterCreationConfigs, useValue: providers.creationConfigs },
      {
        provide: AdvancementDerivedStateService,
        useValue: providers.advancementDerivedStateService
      },
      { provide: CharacterStateProjectionService, useValue: providers.projectionService },
      { provide: CharacterReconciliationRecorder, useValue: providers.reconciliationRecorder },
      { provide: DerivedStateCompiler, useValue: providers.derivedStateCompiler },
      { provide: NewCharacters, useValue: providers.newCharacters },
      { provide: CampaignSheets, useValue: providers.campaignSheets },
      { provide: CharacterProjections, useValue: providers.characterProjections },
      { provide: RuntimeSubjectStateRepository, useValue: providers.runtimeSubjectStates },
      { provide: RuntimeSubjectEffectRepository, useValue: providers.runtimeSubjectEffects },
      { provide: RuntimeSubjectResourceRepository, useValue: providers.runtimeSubjectResources },
      { provide: CharacterEffectExpiry, useValue: providers.characterEffectExpiry },
      { provide: RecoveryStateService, useValue: providers.recoveryService },
      { provide: OwnedCollections, useValue: providers.ownedCollections },
      { provide: EncounterEntityRepository, useValue: providers.encounterEntities },
      { provide: CompendiumBlueprints, useValue: providers.compendiumBlueprints },
      { provide: CombatantRemoval, useValue: providers.combatantRemoval },
      { provide: EventLogRepository, useValue: eventLog },
      { provide: TransactionRunner, useValue: transaction },
      GetRuntimeStateHandler,
      EvaluateEffectExpiryHandler,
      SpendResourceHandler,
      RestoreResourceHandler,
      SetResourceValueHandler,
      ApplyEffectHandler,
      RemoveEffectHandler,
      ExpireEffectsHandler,
      ApplyRecoveryHandler,
      ListCharactersHandler,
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
    ]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();

  const published: IEvent[] = [];
  moduleRef.get(EventBus).subscribe((event) => {
    published.push(event);
  });

  return {
    moduleRef,
    commandBus: moduleRef.get(CommandBus),
    queryBus: moduleRef.get(QueryBus),
    published
  };
}

/** Combat implements the port; no subject of a characters spec is in an encounter. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

/** The characters context of a spec over a fresh database, from `openCharactersSpec`. */
export type CharactersSpec = CharactersFixture & {
  db: GameDb;
  providers: CharacterProviders;
  /** The event log the handlers append to. */
  eventLog: DrizzleEventLogRepository;
  campaign: CampaignContext;
  /** A session of the campaign, without a turn. */
  session: SessionContext;
};

/**
 * A fresh in-memory database with a campaign pinned to `system`, whose player character `pc_1` is
 * in scope, a session of it, and the characters handlers over it (`openCharacters`). A spec
 * seeds the subjects' resources and effects through `providers`. The module's advancement
 * provider and the rules lookup it reads come from `options`; by default there are none.
 */
export async function openCharactersSpec(
  system: CharactersSystem,
  options: { advancementProviders?: AdvancementProviders; rules?: StaticCharacterRules } = {}
): Promise<CharactersSpec> {
  const db = createDatabase(':memory:');
  openDatabases.push(db);
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const transaction = transactionRunnerOn(db);
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const systems = new StaticCharactersSystemSource(system);
  const rulesLookups = new StaticCharacterRulesLookups(options.rules);
  const providers = createCharacterProviders({
    database: drizzle,
    // Sheet files sit next to the database file; a spec that reads or writes one opens its own.
    databaseOptions: new DatabaseOptions(':memory:'),
    transaction,
    eventLog,
    rules: new DrizzleRulesRepository(drizzle),
    systems,
    advancementProviders: options.advancementProviders ?? new StaticAdvancementProviders(),
    rulesLookups,
    combatantRemoval: new NoCombatants(),
    sessionEncounters: new SeededSessionEncounters(drizzle)
  });
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: system.id,
    systemModuleVersion: system.version
  });
  const campaign = charactersCampaign(campaignId, {
    system: { systemModuleId: system.id, systemModuleVersion: system.version }
  });

  providers.characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: system.id,
    systemModuleVersion: system.version,
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    },
    derivedCache: {}
  });

  const fixture = await openCharacters({ providers, systems, rulesLookups, eventLog, transaction });

  return {
    ...fixture,
    db,
    providers,
    eventLog,
    campaign,
    session: charactersSession(campaign, seedSession(db, { campaignId, title: 'Session 1' }))
  };
}

/**
 * Closes every testing module `openCharacters` opened, and the databases `openCharactersSpec`
 * opened; specs call it after each test.
 */
export async function closeCharacters(): Promise<void> {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));

  for (const db of openDatabases.splice(0)) {
    db.close();
  }
}
