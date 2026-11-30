import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { BUILT_MCP_SERVER_ENTRY, createTempDir, releaseStdioResources } from './support/mcp-stdio';

/**
 * The MCP server process closes its application context, and with it the database connection,
 * however it is told to stop, and closes the connection even when the process exits before the
 * context could close. Closing the last connection to a database in WAL mode checkpoints it and
 * deletes the `-wal` file; a process that ends without closing leaves the file behind.
 */

/**
 * What Claude Desktop's built-in host does when it stops a server: on `SIGTERM` it ends the process
 * at once, before any asynchronous shutdown. Loaded before the server's entry, so its listener runs
 * first.
 */
const DESKTOP_HOST_EXIT = 'data:text/javascript,process.on("SIGTERM",()=>process.exit(0))';

const servers: ChildProcessWithoutNullStreams[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.kill('SIGKILL');
  }
  await releaseStdioResources();
});

type Exit = { code: number | null; signal: NodeJS.Signals | null };

/**
 * Launches the built server as an MCP client does and resolves once it answered `initialize`, so
 * it is serving; `exited` settles when the process ends.
 */
async function startServer(nodeOptions: string[] = []) {
  const dataFile = path.join(
    await createTempDir('storywarden-mcp-shutdown-'),
    'storywarden.sqlite'
  );
  const server = spawn(process.execPath, [
    ...nodeOptions,
    BUILT_MCP_SERVER_ENTRY,
    '--stdio',
    '--data-file',
    dataFile,
    '--systems-root',
    REPO_SYSTEMS_ROOT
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
        clientInfo: { name: 'storywarden-shutdown-test', version: '0.0.0' }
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

  it('closes its database when the host ends the process at once on SIGTERM, as Claude Desktop does', async () => {
    const { server, exited, walFile } = await startServer(['--import', DESKTOP_HOST_EXIT]);

    expect(fs.existsSync(walFile)).toBe(true);

    server.kill('SIGTERM');

    await expect(exited).resolves.toEqual({ code: 0, signal: null });
    expect(fs.existsSync(walFile)).toBe(false);
  });

  it('closes its database and exits when the client closes stdin', async () => {
    const { server, exited, walFile } = await startServer();

    expect(fs.existsSync(walFile)).toBe(true);

    server.stdin.end();

    await expect(exited).resolves.toEqual({ code: 0, signal: null });
    expect(fs.existsSync(walFile)).toBe(false);
  });
});
