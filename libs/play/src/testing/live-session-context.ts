import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { databaseFileIn } from '@storywarden/core/config';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import {
  OpenLiveSessionCommand,
  type OpenedLiveSession,
  type OpenLiveSessionRequest
} from '../application/commands/open-live-session.command';
import { createPlayApplication } from './play-application';
import { openPlayStorage, type PlayStorage } from './play-storage';

const tempDirs: string[] = [];
const openStorages: PlayStorage[] = [];
const openApps: INestApplicationContext[] = [];

/**
 * What `openLiveSessionContext` takes: the live session to open, the runtime's options, and the
 * data directory of an earlier context to open it in, as a process started again does.
 */
export type LiveSessionContextOptions = {
  request?: OpenLiveSessionRequest;
  runtime?: Parameters<typeof createScriptedAgentRuntime>[0];
  dataDir?: string;
};

/** The application context of one opened live session, as `openLiveSessionContext` opens it. */
export type LiveSessionContext = OpenedLiveSession & {
  app: INestApplicationContext;
  commandBus: CommandBus;
  queryBus: QueryBus;
  dataDir: string;
  storage: PlayStorage;
  /** The context's agent runtime, which the GM and the draft agent run on. */
  scripted: ReturnType<typeof createScriptedAgentRuntime>;
};

/**
 * An application context of `PlayModule` on a database in a data directory of its own, or in
 * `options.dataDir`, with a scripted agent runtime and the live session `request` names opened
 * through `OpenLiveSessionCommand`, for the specs of play's handlers: they dispatch on its buses
 * with the opened session. `storage` is a second connection that seeds rows and reads what the
 * handlers wrote. `closeLiveSessionContexts` closes everything after each test.
 */
export async function openLiveSessionContext(
  options: LiveSessionContextOptions = {}
): Promise<LiveSessionContext> {
  const dataDir = options.dataDir ?? (await createDataDir());
  const dataFile = databaseFileIn(dataDir);
  const scripted = createScriptedAgentRuntime(options.runtime);
  const app = await createPlayApplication({
    env: {},
    dataFile,
    systemsRoot: REPO_SYSTEMS_ROOT,
    agentRuntime: scripted.runtime
  });
  openApps.push(app);
  const commandBus = app.get(CommandBus);
  const opened = await commandBus.execute(new OpenLiveSessionCommand(options.request ?? {}));
  const storage = openPlayStorage(dataFile);
  openStorages.push(storage);

  return {
    app,
    commandBus,
    queryBus: app.get(QueryBus),
    dataDir,
    storage,
    scripted,
    ...opened
  };
}

/** A data directory of its own, which `closeLiveSessionContexts` removes. */
async function createDataDir(): Promise<string> {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-live-session-context-'));
  tempDirs.push(dataDir);

  return dataDir;
}

/** Closes every context `openLiveSessionContext` opened, and removes its data directory. */
export async function closeLiveSessionContexts(): Promise<void> {
  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(openApps.splice(0).map((app) => app.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
}
