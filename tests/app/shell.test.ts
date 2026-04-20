import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCliShell } from '../../src/app/shell.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-shell-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createCliShell', () => {
  it('starts unattached, advertises shell entry points, and blocks play input', async () => {
    const dataDir = await createTempDir();
    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    expect(shell.getWelcomeMessage()).toContain('/systems');
    expect(shell.getWelcomeMessage()).toContain('/campaign list');
    expect(shell.getWelcomeMessage()).toContain('/campaign create');
    expect(shell.getWelcomeMessage()).toContain('/campaign resume <campaign-id>');

    const help = await shell.handleInput('/campaign');

    expect(help.output).toContain('/campaign list');
    expect(help.output).toContain('/campaign create');
    expect(help.output).toContain('/campaign resume <campaign-id>');
    expect(help.output).toContain('/campaign end-session');
    expect(help.output).toContain('/campaign status');
    expect(help.output).toContain('/campaign draft <theme>');

    await expect(shell.handleInput('/campaign status')).resolves.toEqual({
      output: 'No active campaign. Use /campaign create or /campaign resume <campaign-id>.'
    });
    await expect(shell.handleInput('look around')).resolves.toEqual({
      output: 'No active session. Use /campaign create or /campaign resume <campaign-id>.'
    });
  });

  it('lists installed systems from the systems directory', async () => {
    const dataDir = await createTempDir();
    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    await expect(shell.handleInput('/systems')).resolves.toEqual({
      output: expect.stringContaining('example-fantasy@0.2.0')
    });
  });

  it('lists saved campaigns with their latest session summary when present', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    sessions.create({
      campaignId,
      title: 'Session 7'
    });

    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    await expect(shell.handleInput('/campaign list')).resolves.toEqual({
      output: expect.stringContaining('Ashfall')
    });
    await expect(shell.handleInput('/campaign list')).resolves.toEqual({
      output: expect.stringContaining('latest-session=Session 7 [open]')
    });
  });
});
