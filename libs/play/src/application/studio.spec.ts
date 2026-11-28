import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { createPlayApplication } from '../testing/play-application';
import { openPlayStorage, type PlayStorage } from '../testing/play-storage';
import { LocalStudios, type LocalStudioOptions } from './studio';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';

const tempDirs: string[] = [];
const openStorages: PlayStorage[] = [];
const openApps: INestApplicationContext[] = [];

/**
 * An application context on a database in a data directory of its own, and the storage that
 * reads what its studios wrote.
 */
async function openTempStorage() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-studio-'));
  tempDirs.push(dataDir);
  const dataFile = path.join(dataDir, 'codex-dm.sqlite');
  const app = await createPlayApplication({ env: {}, dataFile, systemsRoot: REPO_SYSTEMS_ROOT });
  openApps.push(app);
  const storage = openPlayStorage(dataFile);
  openStorages.push(storage);

  return { dataDir, storage, app };
}

/** The studio of one campaign, from the context's `LocalStudios`. */
function createLocalStudio(app: INestApplicationContext, options: LocalStudioOptions) {
  return app.get(LocalStudios).create(options);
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

  await Promise.all(openApps.splice(0).map((app) => app.close()));

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('LocalStudios', () => {
  it('promotes generated campaign drafts into local canon by default', async () => {
    const { dataDir, storage, app } = await openTempStorage();
    const studio = await createLocalStudio(app, { agentRuntime: scriptedDraft() });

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
    const { dataDir, storage, app } = await openTempStorage();
    const studio = await createLocalStudio(app, {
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
