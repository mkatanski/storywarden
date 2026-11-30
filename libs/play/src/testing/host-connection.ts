import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { databaseFileIn } from '@storywarden/core/config';
import type { SessionToolRegistry } from '@storywarden/core/mcp';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { z } from 'zod';
import { HostToolRegistries } from '../presenters/mcp/host-tool-registries';
import { createPlayApplication } from './play-application';
import { openPlayStorage, type PlayStorage } from './play-storage';

const tempDirs: string[] = [];
const openStorages: PlayStorage[] = [];
const openApps: INestApplicationContext[] = [];

/** One client connection of the MCP server's host mode, as `openHostConnection` opens it. */
export type HostConnectionContext = {
  app: INestApplicationContext;
  commandBus: CommandBus;
  /** The connection's tools: play's host tools, then the session tools. */
  tools: SessionToolRegistry;
  /** A second connection to the database, which reads what the tools wrote. */
  storage: PlayStorage;
};

/**
 * An application context of `PlayModule` as the MCP server runs it, with no AI provider, on a
 * database in a data directory of its own and the repository's `systems/`, and the tools of one
 * new client connection (`HostToolRegistries.connect`), which plays nothing yet.
 * `closeHostConnections` closes everything after each test.
 */
export async function openHostConnection(): Promise<HostConnectionContext> {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-host-connection-'));
  tempDirs.push(dataDir);
  const dataFile = databaseFileIn(dataDir);
  const app = await createPlayApplication({ env: {}, dataFile, systemsRoot: REPO_SYSTEMS_ROOT });
  openApps.push(app);
  const storage = openPlayStorage(dataFile);
  openStorages.push(storage);

  return {
    app,
    commandBus: app.get(CommandBus),
    tools: app.get(HostToolRegistries).connect(),
    storage
  };
}

/** The module `openPlayingHostConnection` pins its campaign to, whose scout it imports. */
export const HOST_CAMPAIGN_PIN = {
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0'
};

const createdCampaign = z.object({ campaign: z.object({ id: z.string() }) });
const importedCharacter = z.object({ characterId: z.string() });
const openedSession = z.object({ session: z.object({ id: z.string() }) });

/** A connection that plays an open session, as `openPlayingHostConnection` opens it. */
export type PlayingHostConnection = HostConnectionContext & {
  campaignId: string;
  characterId: string;
  /** The open session's value, for queries the specs dispatch on the context's buses. */
  session: SessionContext;
};

/**
 * `openHostConnection`, whose connection then plays as a client's model starts to: it creates an
 * `example-fantasy` campaign, imports the apprentice scout and opens the campaign's session.
 */
export async function openPlayingHostConnection(): Promise<PlayingHostConnection> {
  const context = await openHostConnection();
  const { tools } = context;
  const { campaign } = createdCampaign.parse(
    await tools.execute('create_campaign', {
      systemId: HOST_CAMPAIGN_PIN.systemModuleId,
      systemVersion: HOST_CAMPAIGN_PIN.systemModuleVersion,
      name: 'Ashfall',
      playMode: 'solo'
    })
  );
  const { characterId } = importedCharacter.parse(
    await tools.execute('import_character', { templateId: 'apprentice-scout' })
  );
  const { session } = openedSession.parse(await tools.execute('open_session', {}));

  return {
    ...context,
    campaignId: campaign.id,
    characterId,
    session: { campaignId: campaign.id, system: HOST_CAMPAIGN_PIN, sessionId: session.id }
  };
}

/** Closes every context `openHostConnection` opened, and removes its data directory. */
export async function closeHostConnections(): Promise<void> {
  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(openApps.splice(0).map((app) => app.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
}
