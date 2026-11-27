import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { openStorage } from '#composition/storage.js';

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-runtime-storage-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('openStorage', () => {
  it('opens a migrated database next to its data dir', async () => {
    const dir = await createTempDir();
    const storage = openStorage(path.join(dir, 'codex-dm.sqlite'));

    try {
      const campaignId = storage.campaign.campaigns.create({
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        name: 'Storage',
        playMode: 'solo'
      });

      expect(storage.dataDir).toBe(dir);
      expect(storage.campaign.campaigns.get(campaignId)?.name).toBe('Storage');
    } finally {
      storage.db.close();
    }
  });

  it('rolls back a failed transaction', async () => {
    const dir = await createTempDir();
    const storage = openStorage(path.join(dir, 'codex-dm.sqlite'));
    let campaignId = '';

    try {
      expect(() =>
        storage.transaction(() => {
          campaignId = storage.campaign.campaigns.create({
            systemModuleId: 'example-fantasy',
            systemModuleVersion: '0.2.0',
            name: 'Rolled back',
            playMode: 'solo'
          });
          throw new Error('abort');
        })
      ).toThrow('abort');

      expect(campaignId).not.toBe('');
      expect(storage.campaign.campaigns.get(campaignId)).toBeNull();
    } finally {
      storage.db.close();
    }
  });
});
