import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { loadPinnedSystemModule } from '#domains/game-system/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '#domains/game-system/module-root.js';
import { AppScope } from '#use-cases/scopes/app-scope.js';
import { CampaignScope } from '#use-cases/scopes/campaign-scope.js';
import { builtInAdvancementProviders } from '#use-cases/scopes/advancement-providers.js';

const SYSTEM_MODULE_ID = 'example-fantasy';
const SYSTEM_MODULE_VERSION = '0.2.0';

const tempDirs: string[] = [];
const openAppScopes: AppScope[] = [];

async function createCampaignWithoutSession() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-campaign-scope-'));
  tempDirs.push(dir);

  const appScope = AppScope.open(path.join(dir, 'codex-dm.sqlite'));
  openAppScopes.push(appScope);

  const campaignId = appScope.campaign.campaigns.create({
    name: 'Onboarding',
    playMode: 'solo',
    systemModuleId: SYSTEM_MODULE_ID,
    systemModuleVersion: SYSTEM_MODULE_VERSION
  });
  const campaignScope = new CampaignScope(appScope, {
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

  return { appScope, campaignId, campaignScope };
}

function countRows(appScope: AppScope, table: 'event_log' | 'rules_sections') {
  return (appScope.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
}

afterEach(async () => {
  for (const appScope of openAppScopes.splice(0)) {
    appScope.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('CampaignScope', () => {
  it('builds without a session and writes nothing', async () => {
    const { appScope, campaignId, campaignScope } = await createCampaignWithoutSession();

    expect(appScope.campaign.sessions.listByCampaign(campaignId)).toEqual([]);
    expect(countRows(appScope, 'event_log')).toBe(0);
    expect(countRows(appScope, 'rules_sections')).toBe(0);
    expect(
      appScope.rules.rules.search('initiative', { packId: campaignScope.rulesPack.id })
    ).toEqual([]);
  });

  it('serves onboarding character import without a session', async () => {
    const { campaignId, campaignScope } = await createCampaignWithoutSession();

    const { characterId } = campaignScope.actors.characterService.importLibraryCharacter({
      campaignId,
      templateId: 'apprentice-scout'
    });

    expect(
      campaignScope.actors.characterScope.listPlayableSummaries().map((summary) => summary.id)
    ).toContain(characterId);
  });
});
