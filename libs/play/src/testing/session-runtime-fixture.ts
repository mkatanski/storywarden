import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { EventLogRepository, TurnRepository } from '@storywarden/audit';
import { CampaignRepository, SessionRepository } from '@storywarden/campaigns';
import {
  CharacterRepository,
  ImportCharacterCommand,
  RuntimeSubjectResourceRepository
} from '@storywarden/characters';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { defined } from '@storywarden/shared/testing';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { campaignContextOf, sessionContextOf } from '../application/play-contexts';
import { createPlayApplication } from './play-application';

/**
 * A campaign and a session in an application context of `PlayModule` on a temp database, with a
 * turn started, for the specs of the session use cases and the tools.
 */

export const SYSTEM_MODULE_ID = 'example-fantasy';
export const SYSTEM_MODULE_VERSION = '0.2.0';
export const SESSION_ID = 'session-1';

const tempDirs: string[] = [];
const openApps: INestApplicationContext[] = [];

export async function createSessionFixture(
  systemModuleId = SYSTEM_MODULE_ID,
  systemModuleVersion = SYSTEM_MODULE_VERSION
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-session-runtime-'));
  tempDirs.push(dir);

  const app = await createPlayApplication({
    env: {},
    dataFile: path.join(dir, 'storywarden.sqlite'),
    systemsRoot: REPO_SYSTEMS_ROOT
  });
  openApps.push(app);

  const campaignId = app.get<CampaignRepository>(CampaignRepository).create({
    name: 'Session runtime',
    playMode: 'solo',
    systemModuleId,
    systemModuleVersion
  });
  app.get<SessionRepository>(SessionRepository).ensure({
    id: SESSION_ID,
    campaignId,
    title: 'Session'
  });
  const turn = app
    .get<TurnRepository>(TurnRepository)
    .start({ sessionId: SESSION_ID, policyVersionId: 1 });
  const campaign = campaignContextOf({ id: campaignId, systemModuleId, systemModuleVersion });

  return { app, campaignId, turn, campaign };
}

export type SessionFixture = Awaited<ReturnType<typeof createSessionFixture>>;

/** The fixture's session, whose turn is read from `readTurn` at each access; none by default. */
export function fixtureSession(
  { campaign }: SessionFixture,
  readTurn: () => TurnMetadata | undefined = () => undefined
): SessionContext {
  return sessionContextOf(campaign, SESSION_ID, readTurn);
}

/** Imports a scoped character and a copy pinned to an older module version, both without resources. */
export async function seedCharactersNeedingReconciliation({ app, campaign }: SessionFixture) {
  const characters = app.get<CharacterRepository>(CharacterRepository);
  const { characterId } = await app
    .get(CommandBus)
    .execute(new ImportCharacterCommand(campaign, null, 'apprentice-scout'));
  const imported = defined(characters.get(characterId));

  app
    .get<RuntimeSubjectResourceRepository>(RuntimeSubjectResourceRepository)
    .deleteBySubject({ kind: 'character', id: characterId });
  characters.upsert({
    ...imported,
    id: 'pc-old',
    systemModuleVersion: '0.1.0'
  });

  return characterId;
}

export function listEvents({ app }: SessionFixture, kind: string) {
  return app
    .get<EventLogRepository>(EventLogRepository)
    .listRecent(SESSION_ID, 100)
    .filter((event) => event.kind === kind);
}

/** Closes every fixture's application context and removes its temp dir; register it with `afterEach`. */
export async function closeSessionFixtures() {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
}
