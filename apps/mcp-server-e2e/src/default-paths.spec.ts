import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { databaseFileIn, resolveDataDir } from '@storywarden/core/config';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { testAppPaths } from '@storywarden/play/testing';
import { connectMcpClient, createTempDir, releaseStdioResources } from './support/mcp-stdio';

/**
 * The built server, started without `--data-file` and `--systems-root`, finds both the way every
 * app does: the database in the data directory (`CODEX_DM_DATA_DIR`, or else the user's per-OS
 * folder), and the system modules installed with its bundle, the workspace's `systems/`. The home
 * folder is always a temporary one, so no test touches the user's own data directory.
 */

afterEach(releaseStdioResources);

/**
 * A database in `dataDir` with one campaign pinned to `example-fantasy@0.2.0` and one session of
 * it, the ids the server's arguments name.
 */
async function seedDataDir(dataDir: string) {
  await fsPromises.mkdir(dataDir, { recursive: true });
  const db = createDatabase(databaseFileIn(dataDir));
  runMigrations(db);
  const campaignId = seedCampaign(db);
  const sessionId = seedSession(db, { campaignId });
  db.close();

  return { campaignId, sessionId };
}

/** Starts the built server for the seeded session, with no path arguments, and connects to it. */
async function connectWithoutPaths(
  ids: { campaignId: string; sessionId: string },
  env: Record<string, string>
) {
  return connectMcpClient(
    {
      command: process.execPath,
      args: [
        testAppPaths.mcpServerEntry,
        '--stdio',
        '--campaign-id',
        ids.campaignId,
        '--system-id',
        'example-fantasy',
        '--system-version',
        '0.2.0',
        '--session-id',
        ids.sessionId
      ]
    },
    { env }
  );
}

describe('the MCP server process without path arguments', () => {
  it('opens the database in the data directory CODEX_DM_DATA_DIR names', async () => {
    const dataDir = await createTempDir('codex-dm-mcp-default-paths-');
    const ids = await seedDataDir(dataDir);

    const client = await connectWithoutPaths(ids, {
      CODEX_DM_DATA_DIR: dataDir,
      HOME: await createTempDir('codex-dm-mcp-home-')
    });

    // The server serves only a session it found, on the pinned module it loaded from the systems
    // folder of its install; its write-ahead log shows which database file it holds open.
    await expect(client.listTools()).resolves.toMatchObject({
      tools: expect.arrayContaining([expect.objectContaining({ name: 'roll_dice' })])
    });
    expect(fs.existsSync(`${databaseFileIn(dataDir)}-wal`)).toBe(true);
  });

  it("opens the database in the user's per-OS data directory when CODEX_DM_DATA_DIR is unset", async () => {
    const homeDir = await createTempDir('codex-dm-mcp-home-');
    const dataDir = resolveDataDir({}, { platform: process.platform, homeDir });
    const ids = await seedDataDir(dataDir);

    const client = await connectWithoutPaths(ids, { HOME: homeDir });

    await expect(client.listTools()).resolves.toMatchObject({
      tools: expect.arrayContaining([expect.objectContaining({ name: 'roll_dice' })])
    });
    expect(dataDir.startsWith(path.join(homeDir, path.sep))).toBe(true);
    expect(fs.existsSync(`${databaseFileIn(dataDir)}-wal`)).toBe(true);
  });
});
