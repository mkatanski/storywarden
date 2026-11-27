import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { loadPinnedSystemModule } from '#domains/game-system/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '#domains/game-system/module-root.js';
import { createCampaignRuntime } from '#composition/campaign-runtime.js';
import { openStorage, type Storage } from '#composition/storage.js';
import { builtInAdvancementProviders } from '#composition/advancement-providers.js';

const SYSTEM_MODULE_ID = 'example-fantasy';
const SYSTEM_MODULE_VERSION = '0.2.0';

const tempDirs: string[] = [];
const openStorages: Storage[] = [];

async function createCampaignWithoutSession() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-campaign-runtime-'));
  tempDirs.push(dir);

  const storage = openStorage(path.join(dir, 'codex-dm.sqlite'));
  openStorages.push(storage);

  const campaignId = storage.campaign.campaigns.create({
    name: 'Onboarding',
    playMode: 'solo',
    systemModuleId: SYSTEM_MODULE_ID,
    systemModuleVersion: SYSTEM_MODULE_VERSION
  });
  const runtime = createCampaignRuntime(storage, {
    campaign: {
      id: campaignId,
      systemModuleId: SYSTEM_MODULE_ID,
      systemModuleVersion: SYSTEM_MODULE_VERSION
    },
    system: loadPinnedSystemModule(
      DEFAULT_SYSTEMS_ROOT,
      SYSTEM_MODULE_ID,
      SYSTEM_MODULE_VERSION,
      builtInAdvancementProviders
    ),
    advancementProviders: builtInAdvancementProviders
  });

  return { storage, campaignId, runtime };
}

function countRows(storage: Storage, table: 'event_log' | 'rules_sections') {
  return (storage.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
}

afterEach(async () => {
  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createCampaignRuntime', () => {
  it('builds without a session and writes nothing', async () => {
    const { storage, campaignId, runtime } = await createCampaignWithoutSession();

    expect(storage.campaign.sessions.listByCampaign(campaignId)).toEqual([]);
    expect(countRows(storage, 'event_log')).toBe(0);
    expect(countRows(storage, 'rules_sections')).toBe(0);
    expect(storage.rules.rules.search('initiative', { packId: runtime.rulesPack.id })).toEqual([]);
  });

  it('serves onboarding character import without a session', async () => {
    const { campaignId, runtime } = await createCampaignWithoutSession();

    const { characterId } = runtime.actors.characterService.importLibraryCharacter({
      campaignId,
      templateId: 'apprentice-scout'
    });

    expect(
      runtime.actors.characterScope.listPlayableSummaries().map((summary) => summary.id)
    ).toContain(characterId);
  });
});
