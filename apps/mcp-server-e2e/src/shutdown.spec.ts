import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { testAppPaths } from '@storywarden/play/testing';
import { createTempDir, releaseStdioResources } from './support/mcp-stdio';

/**
 * The MCP server process closes its application context, and with it the database connection,
 * however it is told to stop. Closing the last connection to a database in WAL mode checkpoints it
 * and deletes the `-wal` file; a process that ends without closing leaves the file behind.
 */

const servers: ChildProcessWithoutNullStreams[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.kill('SIGKILL');
  }
  await releaseStdioResources();
});

type Exit = { code: number | null; signal: NodeJS.Signals | null };

/** A database file with one campaign pinned to `example-fantasy@0.2.0` and one session of it. */
async function seedDataFile() {
  const dataFile = path.join(await createTempDir('codex-dm-mcp-shutdown-'), 'codex-dm.sqlite');
  const db = createDatabase(dataFile);
  runMigrations(db);
  const campaignId = seedCampaign(db);
  const sessionId = seedSession(db, { campaignId });
  db.close();

  return { dataFile, campaignId, sessionId };
}

/**
 * Launches the built server as Codex does and resolves once it answered `initialize`, so it is
 * serving; `exited` settles when the process ends.
 */
async function startServer() {
  const { dataFile, campaignId, sessionId } = await seedDataFile();
  const server = spawn(process.execPath, [
    testAppPaths.mcpServerEntry,
    '--stdio',
    '--campaign-id',
    campaignId,
    '--data-file',
    dataFile,
    '--systems-root',
    REPO_SYSTEMS_ROOT,
    '--system-id',
    'example-fantasy',
    '--system-version',
    '0.2.0',
    '--session-id',
    sessionId
  ]);
  servers.push(server);

  const exited = new Promise<Exit>((resolve) => {
    server.once('exit', (code, signal) => {
      resolve({ code, signal });
    });
  });
  const answered = new Promise<void>((resolve, reject) => {
    server.stdout.on('data', (chunk: Buffer) => {
      if (chunk.toString('utf8').includes('"id":1')) {
        resolve();
      }
    });
    void exited.then(() => {
      reject(new Error('The MCP server ended before it answered initialize'));
    });
  });

  server.stdin.write(
    `${JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'codex-dm-shutdown-test', version: '0.0.0' }
      }
    })}\n`
  );
  await answered;

  return { server, exited, walFile: `${dataFile}-wal` };
}

describe('the MCP server process', () => {
  it.each(['SIGTERM', 'SIGHUP', 'SIGINT'] as const)(
    'closes its database before it ends on %s',
    async (signal) => {
      const { server, exited, walFile } = await startServer();

      expect(fs.existsSync(walFile)).toBe(true);

      server.kill(signal);

      await expect(exited).resolves.toEqual({ code: null, signal });
      expect(fs.existsSync(walFile)).toBe(false);
    }
  );

  it('closes its database and exits when Codex closes stdin', async () => {
    const { server, exited, walFile } = await startServer();

    expect(fs.existsSync(walFile)).toBe(true);

    server.stdin.end();

    await expect(exited).resolves.toEqual({ code: 0, signal: null });
    expect(fs.existsSync(walFile)).toBe(false);
  });
});
