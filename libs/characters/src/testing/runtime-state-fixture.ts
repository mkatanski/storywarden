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
import { CharacterScope } from '../application/characters/character-scope';
import { ApplyEffectHandler } from '../application/commands/apply-effect.handler';
import { ApplyRecoveryHandler } from '../application/commands/apply-recovery.handler';
import { ExpireEffectsHandler } from '../application/commands/expire-effects.handler';
import { RemoveEffectHandler } from '../application/commands/remove-effect.handler';
import { RestoreResourceHandler } from '../application/commands/restore-resource.handler';
import { SetResourceValueHandler } from '../application/commands/set-resource-value.handler';
import { SpendResourceHandler } from '../application/commands/spend-resource.handler';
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
import { CharacterEffectExpiry } from '../application/state/character-effect-expiry';
import { RecoveryStateService } from '../application/state/recovery-state.service';
import { EffectTools } from '../presenters/mcp/effect.tools';
import { RecoveryTools } from '../presenters/mcp/recovery.tools';
import { RuntimeStateTools } from '../presenters/mcp/runtime-state.tools';
import { createCharacterProviders, type CharacterProviders } from './character-providers';
import { charactersCampaign, charactersSession } from './characters-contexts';
import {
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from './characters-systems';

/** What `openRuntimeState` builds the handlers over: providers built with `new`, and their ports. */
export type RuntimeStateInputs = {
  providers: CharacterProviders;
  systems: CharactersSystemSource;
  eventLog: EventLogRepository;
  transaction: TransactionRunner;
};

/** The runtime state handlers and tools of a spec, on an initialized testing module. */
export type RuntimeStateFixture = {
  moduleRef: TestingModule;
  commandBus: CommandBus;
  queryBus: QueryBus;
  /** Every event the handlers published, in order. */
  published: IEvent[];
};

const openModules: TestingModule[] = [];
const openDatabases: GameDb[] = [];

/**
 * The runtime state command and query handlers on the buses of `CqrsModule`, with the runtime
 * state, effect and recovery tools, over the given providers, which a spec reaches through the same
 * instances. The module is initialized, so the buses know the handlers; `closeRuntimeState` closes
 * it.
 */
export async function openRuntimeState({
  providers,
  systems,
  eventLog,
  transaction
}: RuntimeStateInputs): Promise<RuntimeStateFixture> {
  const moduleRef = await Test.createTestingModule({
    imports: [CqrsModule.forRoot()],
    providers: [
      { provide: CharacterScope, useValue: providers.characterScope },
      { provide: CharactersSystemSource, useValue: systems },
      { provide: RuntimeSubjectStateRepository, useValue: providers.runtimeSubjectStates },
      { provide: RuntimeSubjectEffectRepository, useValue: providers.runtimeSubjectEffects },
      { provide: RuntimeSubjectResourceRepository, useValue: providers.runtimeSubjectResources },
      { provide: CharacterEffectExpiry, useValue: providers.characterEffectExpiry },
      { provide: RecoveryStateService, useValue: providers.recoveryService },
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

/** Combat implements the port; no subject of a runtime state spec is in an encounter. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

/** The runtime state of a spec over a fresh database, from `openRuntimeStateSpec`. */
export type RuntimeStateSpec = RuntimeStateFixture & {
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
 * in scope, a session of it, and the runtime state handlers over it (`openRuntimeState`). A spec
 * seeds the subjects' resources and effects through `providers`.
 */
export async function openRuntimeStateSpec(system: CharactersSystem): Promise<RuntimeStateSpec> {
  const db = createDatabase(':memory:');
  openDatabases.push(db);
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const transaction = transactionRunnerOn(db);
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const systems = new StaticCharactersSystemSource(system);
  const providers = createCharacterProviders({
    database: drizzle,
    // No runtime state spec reads or writes a sheet file.
    databaseOptions: new DatabaseOptions(':memory:'),
    transaction,
    eventLog,
    rules: new DrizzleRulesRepository(drizzle),
    systems,
    advancementProviders: new StaticAdvancementProviders(),
    rulesLookups: new StaticCharacterRulesLookups(),
    combatantRemoval: new NoCombatants()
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

  const fixture = await openRuntimeState({ providers, systems, eventLog, transaction });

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
 * Closes every testing module `openRuntimeState` opened, and the databases `openRuntimeStateSpec`
 * opened; specs call it after each test.
 */
export async function closeRuntimeState(): Promise<void> {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));

  for (const db of openDatabases.splice(0)) {
    db.close();
  }
}
