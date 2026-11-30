import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CommandBus, CqrsModule, EventBus, type IEvent, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { EventLogRepository } from '@storywarden/audit';
import { DrizzleEventLogRepository } from '@storywarden/audit/testing';
import { CharacterScope } from '@storywarden/characters';
import { DrizzleCharacterRepository } from '@storywarden/characters/testing';
import {
  createDatabase,
  DatabaseOptions,
  runMigrations,
  TransactionRunner,
  type GameDb
} from '@storywarden/core/database';
import { drizzleDatabaseOn, transactionRunnerOn } from '@storywarden/core/testing';
import { ActivatePolicyVersionHandler } from '../application/commands/activate-policy-version.handler';
import { CreateCampaignHandler } from '../application/commands/create-campaign.handler';
import { DraftPolicyVersionHandler } from '../application/commands/draft-policy-version.handler';
import { EndSessionHandler } from '../application/commands/end-session.handler';
import { EnsureCampaignHandler } from '../application/commands/ensure-campaign.handler';
import { EnsureSessionHandler } from '../application/commands/ensure-session.handler';
import { SaveCheckpointHandler } from '../application/commands/save-checkpoint.handler';
import { StartSessionHandler } from '../application/commands/start-session.handler';
import { UpdateRecapHandler } from '../application/commands/update-recap.handler';
import { UpdateSceneHandler } from '../application/commands/update-scene.handler';
import { WriteCampaignDraftHandler } from '../application/commands/write-campaign-draft.handler';
import { CampaignPolicyFiles } from '../application/ports/campaign-policy-files.port';
import { CampaignRepository } from '../application/ports/campaign.repository';
import { CanonRepository } from '../application/ports/canon.repository';
import { CheckpointRepository } from '../application/ports/checkpoint.repository';
import { PolicyVersionRepository } from '../application/ports/policy-version.repository';
import { SessionRepository } from '../application/ports/session.repository';
import { DiffPolicyVersionsHandler } from '../application/queries/diff-policy-versions.handler';
import { GetActivePolicyHandler } from '../application/queries/get-active-policy.handler';
import { GetCampaignHandler } from '../application/queries/get-campaign.handler';
import { GetCheckpointHandler } from '../application/queries/get-checkpoint.handler';
import { GetOpenSessionHandler } from '../application/queries/get-open-session.handler';
import { GetSceneStateHandler } from '../application/queries/get-scene-state.handler';
import { GetSessionHandler } from '../application/queries/get-session.handler';
import { ListCampaignsHandler } from '../application/queries/list-campaigns.handler';
import { SceneTools } from '../presenters/mcp/scene.tools';
import { createCampaignProviders, type CampaignProviders } from './campaign-providers';

/** The campaigns context of a spec, on an initialized testing module. */
export type CampaignsFixture = CampaignProviders & {
  moduleRef: TestingModule;
  commandBus: CommandBus;
  queryBus: QueryBus;
  /** The connection to the fixture's database, for seeding rows the handlers read. */
  db: GameDb;
  /** The data directory, where the policy files are written. */
  dataDir: string;
  /** The event log the handlers append to. */
  eventLog: EventLogRepository;
  /** Every event the handlers published, in order. */
  published: IEvent[];
};

const openModules: TestingModule[] = [];
const openDatabases: GameDb[] = [];
const tempDirs: string[] = [];

/** What a spec may hand to `openCampaigns` in place of the fixture's own. */
export type CampaignsFixtureOptions = {
  /** The event log the handlers append to; the database's when left out. */
  eventLog?: EventLogRepository;
  /**
   * A connection the handlers write to, such as a traced one, in place of a database file in the
   * data directory; the fixture migrates it if needed and closes it with the others.
   */
  connection?: GameDb;
};

/**
 * The campaigns handlers and the scene tools on the buses of `CqrsModule`, over the Drizzle
 * repositories on a migrated database in a data directory of its own, or on the connection the
 * spec hands in, with the campaign's party read through characters' `CharacterScope`. The event log
 * is the database's, unless the spec hands in one. The module is initialized, so the buses know the
 * handlers; `closeCampaigns` closes it.
 */
export async function openCampaigns(
  options: CampaignsFixtureOptions = {}
): Promise<CampaignsFixture> {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'campaigns-fixture-'));
  tempDirs.push(dataDir);
  // The policy files live next to this file, whether or not the database is in it.
  const dataFile = path.join(dataDir, 'storywarden.sqlite');
  const db = options.connection ?? createDatabase(dataFile);
  openDatabases.push(db);
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const providers = createCampaignProviders({
    drizzle,
    databaseOptions: new DatabaseOptions(dataFile)
  });
  const eventLog = options.eventLog ?? new DrizzleEventLogRepository(drizzle);
  const moduleRef = await Test.createTestingModule({
    imports: [CqrsModule.forRoot()],
    providers: [
      CreateCampaignHandler,
      EnsureCampaignHandler,
      DraftPolicyVersionHandler,
      ActivatePolicyVersionHandler,
      StartSessionHandler,
      EnsureSessionHandler,
      EndSessionHandler,
      UpdateSceneHandler,
      UpdateRecapHandler,
      SaveCheckpointHandler,
      WriteCampaignDraftHandler,
      GetCampaignHandler,
      ListCampaignsHandler,
      GetActivePolicyHandler,
      DiffPolicyVersionsHandler,
      GetSessionHandler,
      GetOpenSessionHandler,
      GetSceneStateHandler,
      GetCheckpointHandler,
      SceneTools,
      { provide: CampaignRepository, useValue: providers.campaigns },
      { provide: CanonRepository, useValue: providers.canon },
      { provide: SessionRepository, useValue: providers.sessions },
      { provide: PolicyVersionRepository, useValue: providers.policyVersions },
      { provide: CheckpointRepository, useValue: providers.checkpoints },
      { provide: CampaignPolicyFiles, useValue: providers.policyFiles },
      { provide: TransactionRunner, useValue: transactionRunnerOn(db) },
      { provide: EventLogRepository, useValue: eventLog },
      {
        provide: CharacterScope,
        useValue: new CharacterScope(new DrizzleCharacterRepository(drizzle))
      }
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
    ...providers,
    moduleRef,
    commandBus: moduleRef.get(CommandBus),
    queryBus: moduleRef.get(QueryBus),
    db,
    dataDir,
    eventLog,
    published
  };
}

/**
 * Closes every testing module `openCampaigns` opened, their databases, and removes their data
 * directories; specs call it after each test.
 */
export async function closeCampaigns(): Promise<void> {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));

  for (const db of openDatabases.splice(0)) {
    db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
}
