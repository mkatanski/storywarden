import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalStudio } from '#use-cases/studio.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteCanonRepository } from '#domains/campaign/canon-repository.js';
import { createScriptedAgentRuntime } from '../support/scripted-agent-runtime.js';

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-studio-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createLocalStudio', () => {
  it('promotes generated campaign drafts into local canon by default', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    scripted.queueOutputs({
      title: 'The Bell of Tides',
      synopsis: 'A ruined abbey calls from below the marsh.'
    });
    const studio = createLocalStudio(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { agentRuntime: scripted.runtime }
    );

    const result = await studio.generateCampaign({
      rootDir: path.join(dataDir, 'campaigns'),
      theme: 'mysterious ruins',
      playMode: 'solo'
    });

    expect(result.canonPromoted).toBe(true);
    expect(result.canonEntryId).toEqual(expect.any(String));

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const canon = new SqliteCanonRepository(db);

    expect(canon.listByCampaign('default-campaign')).toEqual([
      expect.objectContaining({
        kind: 'campaign_draft',
        title: 'The Bell of Tides'
      })
    ]);
  });
});
