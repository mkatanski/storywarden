import { CommandBus, CqrsModule, EventBus, type IEvent, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { EventLogRepository } from '@storywarden/audit';
import { createFakeEventLog, type FakeEventLog } from '@storywarden/audit/testing';
import { createDatabase, runMigrations, type GameDb } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import {
  AdvancementDerivedStateService,
  CharacterScope,
  RuntimeSubjectSheets,
  type RuntimeSubjectSheet
} from '@storywarden/characters';
import {
  DrizzleCharacterDerivedStateRepository,
  DrizzleCharacterRepository,
  DrizzleEncounterEntityRepository,
  EncounterEntityDerivedCaches,
  EncounterEntityScope,
  SeededSessionEncounters,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { CheckSubjects } from '../application/check-subjects';
import { ResolveAttackHandler } from '../application/commands/resolve-attack.handler';
import { ResolveCheckHandler } from '../application/commands/resolve-check.handler';
import { ResolveContestHandler } from '../application/commands/resolve-contest.handler';
import { ResolveSaveHandler } from '../application/commands/resolve-save.handler';
import { RollDiceHandler } from '../application/commands/roll-dice.handler';
import { ChecksSystemSource } from '../application/ports/checks-system-source.port';
import { DiceSeeds } from '../application/ports/dice-seeds.port';
import { GetCheckProfileHandler } from '../application/queries/get-check-profile.handler';
import type { CheckProfile } from '../domain/check.types';
import { checksSession, StaticChecksSystemSource } from './checks-systems';
import { FixedDiceSeeds } from './fixed-dice-seeds';

/** The sheet of the subject a request names, or null when the spec's session has none. */
export type FindSubjectSheet = (subject: RuntimeSubjectRef) => RuntimeSubjectSheet | null;

/** The checks context of a spec, on an initialized testing module. */
export type ChecksFixture = {
  moduleRef: TestingModule;
  commandBus: CommandBus;
  queryBus: QueryBus;
  /** Every append of the handlers, in order. */
  eventLog: FakeEventLog;
  /** Every event the handlers published, in order. */
  published: IEvent[];
};

const openModules: TestingModule[] = [];
const openDatabases: GameDb[] = [];

/**
 * The subject sheets of `checksSession`: built for real on an in-memory database, with `find`
 * answered by `findSubject` for that session, so a spec hands in sheets that stored characters and
 * entities could not hold.
 */
function subjectSheetsOf(findSubject: FindSubjectSheet): RuntimeSubjectSheets {
  const db = createDatabase(':memory:');
  openDatabases.push(db);
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const subjectSheets = new RuntimeSubjectSheets(
    new CharacterScope(new DrizzleCharacterRepository(drizzle)),
    new EncounterEntityScope(
      new DrizzleEncounterEntityRepository(drizzle),
      new SeededSessionEncounters(drizzle)
    ),
    new EncounterEntityDerivedCaches(
      new AdvancementDerivedStateService(
        new DrizzleCharacterDerivedStateRepository(drizzle),
        new StaticAdvancementProviders(),
        new StaticCharactersSystemSource()
      ),
      new StaticCharacterRulesLookups()
    )
  );

  vi.spyOn(subjectSheets, 'find').mockImplementation((session, subject) =>
    session.campaignId === checksSession.campaignId && session.sessionId === checksSession.sessionId
      ? findSubject(subject)
      : null
  );

  return subjectSheets;
}

/**
 * The checks handlers on the buses of `CqrsModule`, for `checksSession`, whose campaign is pinned
 * to a module whose resolution profiles are `profiles`, with the subjects `findSubject` hands out,
 * a fake event log, and rolls that draw `diceSeeds` in order (`FixedDiceSeeds`; by default every
 * roll draws 7, a natural 13 on a d20). The module is initialized, so the buses know the handlers;
 * `closeChecks` closes it.
 */
export async function openChecks(
  profiles: CheckProfile[],
  findSubject: FindSubjectSheet,
  diceSeeds: readonly number[] = [7]
): Promise<ChecksFixture> {
  const eventLog = createFakeEventLog();
  const moduleRef = await Test.createTestingModule({
    imports: [CqrsModule.forRoot()],
    providers: [
      CheckSubjects,
      GetCheckProfileHandler,
      ResolveCheckHandler,
      ResolveSaveHandler,
      ResolveAttackHandler,
      ResolveContestHandler,
      RollDiceHandler,
      { provide: DiceSeeds, useValue: new FixedDiceSeeds(diceSeeds) },
      { provide: RuntimeSubjectSheets, useValue: subjectSheetsOf(findSubject) },
      {
        provide: ChecksSystemSource,
        useValue: new StaticChecksSystemSource({ resolution: { profiles } })
      },
      { provide: EventLogRepository, useValue: eventLog }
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
    eventLog,
    published
  };
}

/**
 * Closes every testing module `openChecks` opened, and the databases under their subject sheets;
 * specs call it after each test.
 */
export async function closeChecks(): Promise<void> {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));

  for (const db of openDatabases.splice(0)) {
    db.close();
  }
}
