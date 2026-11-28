import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openPlayStorage, type PlayStorage } from '../testing/play-storage';
import { LocalStudios, type LocalStudioOptions } from './studio';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';

const tempDirs: string[] = [];
const openStorages: PlayStorage[] = [];

async function openTempStorage() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-studio-'));
  tempDirs.push(dataDir);
  const storage = openPlayStorage(path.join(dataDir, 'codex-dm.sqlite'));
  openStorages.push(storage);

  return { dataDir, storage };
}

/** The studio of one campaign on the storage's campaigns and studio service. */
function createLocalStudio(storage: PlayStorage, options: LocalStudioOptions) {
  return new LocalStudios(storage.campaign.campaigns, storage.campaign.studioService).create(
    options
  );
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

describe('LocalStudios', () => {
  it('promotes generated campaign drafts into local canon by default', async () => {
    const { dataDir, storage } = await openTempStorage();
    const studio = createLocalStudio(storage, { agentRuntime: scriptedDraft() });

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
    const studio = createLocalStudio(storage, {
      agentRuntime: scriptedDraft(),
      autoPromote: false
    });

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
