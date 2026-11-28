import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { afterEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { GameDatabase } from '@storywarden/core/database';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { openPlayStorage } from '../../testing/play-storage';
import { cleanupTempDirs, createTempDir } from '../../testing/persistent-tool-registry-fixture';
import { createPersistentToolRegistry } from '../../tool-server.entry';

// Records the application context of every registry, so a test can check that it closed the
// connection again.
const { createdApps } = vi.hoisted(() => ({ createdApps: [] as INestApplicationContext[] }));

vi.mock('../../play-application.entry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../play-application.entry')>();

  return {
    createPlayApplication: async (options: Parameters<typeof actual.createPlayApplication>[0]) => {
      const app = await actual.createPlayApplication(options);
      createdApps.push(app);
      return app;
    }
  };
});

afterEach(async () => {
  await Promise.all(createdApps.splice(0).map((app) => app.close()));
  await cleanupTempDirs();
});

/** A database with one campaign pinned to example-fantasy@0.2.0 and one session of it. */
async function seedCampaignSession() {
  const dataFile = path.join(await createTempDir(), 'codex-dm.sqlite');
  const storage = openPlayStorage(dataFile);
  const { campaigns, sessions } = storage.campaign;
  const campaignId = campaigns.create({
    name: 'Lifecycle',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });
  const sessionId = sessions.create({ campaignId, title: 'Session 1' });

  storage.db.close();

  return {
    campaignId,
    dataFile,
    systemsRoot: REPO_SYSTEMS_ROOT,
    systemId: 'example-fantasy',
    systemVersion: '0.2.0',
    sessionId
  };
}

function onlyConnection() {
  expect(createdApps).toHaveLength(1);

  return defined(createdApps[0], 'application context').get<GameDatabase>(GameDatabase).connection;
}

describe('createPersistentToolRegistry', () => {
  it('serves the tools from a context that close() closes, and closing twice is safe', async () => {
    const tools = await createPersistentToolRegistry(await seedCampaignSession());

    await expect(tools.registry.execute('list_characters', {})).resolves.toEqual({
      characters: []
    });
    expect(onlyConnection().open).toBe(true);

    await tools.close();

    expect(onlyConnection().open).toBe(false);
    await expect(tools.close()).resolves.toBeUndefined();
  });

  it('closes its context before rethrowing when the session is missing', async () => {
    const options = await seedCampaignSession();

    await expect(
      createPersistentToolRegistry({ ...options, sessionId: 'missing-session' })
    ).rejects.toThrow('Missing session: missing-session');
    expect(onlyConnection().open).toBe(false);
  });

  it('closes its context before rethrowing when the campaign is missing', async () => {
    const options = await seedCampaignSession();

    await expect(
      createPersistentToolRegistry({ ...options, campaignId: 'missing-campaign' })
    ).rejects.toThrow('Missing campaign: missing-campaign');
    expect(onlyConnection().open).toBe(false);
  });
});
