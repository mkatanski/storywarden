import { CommandBus, CqrsModule, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { EventLogRepository } from '@storywarden/audit';
import { createFakeEventLog, type FakeEventLog } from '@storywarden/audit/testing';
import { createDatabase, runMigrations, type GameDb } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { IndexRulesPackHandler } from '../application/commands/index-rules-pack.handler';
import { LookUpRulesHandler } from '../application/commands/look-up-rules.handler';
import { RulesRepository } from '../application/ports/rules.repository';
import { RulesSystemSource, type RulesSystem } from '../application/ports/rules-system-source.port';
import { GetCompendiumEntryHandler } from '../application/queries/get-compendium-entry.handler';
import { GetCompendiumRecordsHandler } from '../application/queries/get-compendium-records.handler';
import { GetPlayBundleHandler } from '../application/queries/get-play-bundle.handler';
import { GetRelatedRecordsHandler } from '../application/queries/get-related-records.handler';
import { SearchRulesHandler } from '../application/queries/search-rules.handler';
import { DrizzleRulesRepository } from '../infrastructure/persistence/drizzle-rules.repository';
import { StaticRulesSystemSource } from './rules-systems';

/** The rules context of a spec, on an initialized testing module. */
export type RulesFixture = {
  moduleRef: TestingModule;
  commandBus: CommandBus;
  queryBus: QueryBus;
  /** The repository the handlers read and write, on an in-memory database of its own. */
  rules: DrizzleRulesRepository;
  /** Every append of the handlers, in order. */
  eventLog: FakeEventLog;
};

const openModules: TestingModule[] = [];
const openDatabases: GameDb[] = [];

/**
 * The rules handlers on the buses of `CqrsModule`, over the modules `systems` serves (by default
 * `example-fantasy@0.2.0` with no rules), a real repository on a fresh in-memory database and a
 * fake event log. The module is initialized, so the buses know the handlers; `closeRules` closes
 * it.
 */
export async function openRules(...systems: RulesSystem[]): Promise<RulesFixture> {
  const db = createDatabase(':memory:');
  openDatabases.push(db);
  runMigrations(db);

  const rules = new DrizzleRulesRepository(drizzleDatabaseOn(db));
  const eventLog = createFakeEventLog();
  const moduleRef = await Test.createTestingModule({
    imports: [CqrsModule.forRoot()],
    providers: [
      IndexRulesPackHandler,
      LookUpRulesHandler,
      GetCompendiumEntryHandler,
      GetCompendiumRecordsHandler,
      GetRelatedRecordsHandler,
      GetPlayBundleHandler,
      SearchRulesHandler,
      { provide: RulesRepository, useValue: rules },
      { provide: RulesSystemSource, useValue: new StaticRulesSystemSource(...systems) },
      { provide: EventLogRepository, useValue: eventLog }
    ]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();

  return {
    moduleRef,
    commandBus: moduleRef.get(CommandBus),
    queryBus: moduleRef.get(QueryBus),
    rules,
    eventLog
  };
}

/**
 * Closes every testing module `openRules` opened, and the databases under their repositories;
 * specs call it after each test.
 */
export async function closeRules(): Promise<void> {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));

  for (const db of openDatabases.splice(0)) {
    db.close();
  }
}
