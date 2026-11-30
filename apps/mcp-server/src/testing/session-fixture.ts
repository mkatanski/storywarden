import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import type { McpServerPaths } from '../mcp-server-args';

const tempDirs: string[] = [];

/** An empty temporary directory, removed by `cleanupTempDirs`. */
export async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-mcp-server-'));
  tempDirs.push(dir);
  return dir;
}

/** Removes every temp dir that `createTempDir` made for the current test. */
export async function cleanupTempDirs() {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
}

/** The server's paths: a database file not created yet, and the repository's system modules. */
export async function createServerPaths(): Promise<McpServerPaths> {
  return {
    dataFile: path.join(await createTempDir(), 'storywarden.sqlite'),
    systemsRoot: REPO_SYSTEMS_ROOT
  };
}
