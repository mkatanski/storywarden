import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { databaseFileIn, resolveDataDir } from '@storywarden/core/config';
import {
  BUILT_MCP_SERVER_ENTRY,
  connectMcpClient,
  createTempDir,
  releaseStdioResources
} from './support/mcp-stdio';

/**
 * The built server, started without `--data-file` and `--systems-root`, finds both the way every
 * app does: the database in the data directory (`STORYWARDEN_DATA_DIR`, or else the user's per-OS
 * folder), and the system modules installed with its bundle, the workspace's `systems/`. The home
 * folder is always a temporary one, so no test touches the user's own data directory.
 */

afterEach(releaseStdioResources);

/** Starts the built server with no argument but `--stdio`, and connects to it. */
async function connectWithoutPaths(env: Record<string, string>) {
  return connectMcpClient(
    { command: process.execPath, args: [BUILT_MCP_SERVER_ENTRY, '--stdio'] },
    { env }
  );
}

/** The ids of the installed system modules the server lists, which it found next to its bundle. */
async function listedSystems(client: Awaited<ReturnType<typeof connectWithoutPaths>>) {
  const { structuredContent } = await client.callTool({ name: 'list_systems', arguments: {} });

  return JSON.stringify(structuredContent);
}

describe('the MCP server process without path arguments', () => {
  it('opens the database in the data directory STORYWARDEN_DATA_DIR names', async () => {
    const dataDir = path.join(await createTempDir('storywarden-mcp-default-paths-'), 'data');

    const client = await connectWithoutPaths({
      STORYWARDEN_DATA_DIR: dataDir,
      HOME: await createTempDir('storywarden-mcp-home-')
    });

    // The server lists the modules of its install; its write-ahead log shows which database file
    // it holds open.
    await expect(listedSystems(client)).resolves.toContain('"id":"dnd5e-basic"');
    expect(fs.existsSync(`${databaseFileIn(dataDir)}-wal`)).toBe(true);
  });

  it("opens the database in the user's per-OS data directory when STORYWARDEN_DATA_DIR is unset", async () => {
    const homeDir = await createTempDir('storywarden-mcp-home-');
    const dataDir = resolveDataDir({}, { platform: process.platform, homeDir });

    const client = await connectWithoutPaths({ HOME: homeDir });

    await expect(listedSystems(client)).resolves.toContain('"id":"dnd5e-basic"');
    expect(dataDir.startsWith(path.join(homeDir, path.sep))).toBe(true);
    expect(fs.existsSync(`${databaseFileIn(dataDir)}-wal`)).toBe(true);
  });
});
