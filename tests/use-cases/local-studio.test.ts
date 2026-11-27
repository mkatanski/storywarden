import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openStorage, type Storage } from '#composition/storage.js';
import { createLocalStudio } from '#use-cases/studio.js';
import { createScriptedAgentRuntime } from '../support/scripted-agent-runtime.js';

const tempDirs: string[] = [];
const openStorages: Storage[] = [];

async function openTempStorage() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-studio-'));
  tempDirs.push(dataDir);
  const storage = openStorage(path.join(dataDir, 'codex-dm.sqlite'));
  openStorages.push(storage);

  return { dataDir, storage };
}

function scriptedDraft() {
  const scripted = createScriptedAgentRuntime();
  scripted.queueOutputs({
    title: 'The Bell of Tides',
    synopsis: 'A ruined abbey calls from below the marsh.'
  });

  return scripted.runtime;
}

afterEach(async () => {
  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createLocalStudio', () => {
  it('promotes generated campaign drafts into local canon by default', async () => {
    const { dataDir, storage } = await openTempStorage();
    const studio = createLocalStudio(
      storage,
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { agentRuntime: scriptedDraft() }
    );

    const result = await studio.generateCampaign({
      rootDir: path.join(dataDir, 'campaigns'),
      theme: 'mysterious ruins',
      playMode: 'solo'
    });

    expect(result.canonPromoted).toBe(true);
    expect(result.canonEntryId).toEqual(expect.any(String));
    expect(storage.campaign.canon.listByCampaign('default-campaign')).toEqual([
      expect.objectContaining({
        kind: 'campaign_draft',
        title: 'The Bell of Tides'
      })
    ]);
  });

  it('writes the draft without promoting it when auto-promotion is off', async () => {
    const { dataDir, storage } = await openTempStorage();
    const studio = createLocalStudio(
      storage,
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { agentRuntime: scriptedDraft(), autoPromote: false }
    );

    const result = await studio.generateCampaign({
      rootDir: path.join(dataDir, 'campaigns'),
      theme: 'mysterious ruins',
      playMode: 'solo'
    });

    expect(result.canonPromoted).toBe(false);
    expect(result.files).toHaveLength(1);
    expect(storage.campaign.canon.listByCampaign('default-campaign')).toEqual([]);
  });
});
