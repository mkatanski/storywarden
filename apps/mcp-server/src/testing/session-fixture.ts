import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { openPlayStorage } from '@storywarden/play/testing';

const tempDirs: string[] = [];

/** An empty temporary directory, removed by `cleanupTempDirs`. */
export async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-mcp-server-'));
  tempDirs.push(dir);
  return dir;
}

/** Removes every temp dir that `createTempDir` made for the current test. */
export async function cleanupTempDirs() {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
}

/**
 * The server's arguments for a database with one campaign pinned to `example-fantasy@0.2.0` and
 * one session of it, without a turn context file.
 */
export async function seedCampaignSession() {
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
