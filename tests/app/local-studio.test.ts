import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalStudio } from '../../src/app/studio.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCanonRepository } from '../../src/db/repositories/canon-repository.js';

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
    const studio = createLocalStudio(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        generateDraft: () =>
          Promise.resolve({
            slug: 'bell-of-tides',
            title: 'The Bell of Tides',
            synopsis: 'A ruined abbey calls from below the marsh.'
          })
      }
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
    const canon = createCanonRepository(db);

    expect(canon.listByCampaign('default-campaign')).toEqual([
      expect.objectContaining({
        kind: 'campaign_draft',
        title: 'The Bell of Tides'
      })
    ]);
  });
});
