import path from 'node:path';
import { loadConfig, type EnvInput } from '#infra/config/env.js';
import { openStorage } from '#composition/index.js';
import type { Storywarden } from './api/handles.js';
import { listCampaignSummaries } from './storywarden/campaign-records.js';
import { createCampaign, resumeCampaign } from './storywarden/campaigns.js';
import { listSystemSummaries } from './storywarden/systems.js';
import type { StorywardenContext, StorywardenOptions } from './storywarden/types.js';

export type { StorywardenOptions } from './storywarden/types.js';

/**
 * Opens the use-cases facade on the configured data directory. `dispose()` closes the storage the
 * facade opened, which its onboarding handles use; a session handle has storage of its own.
 */
export function openStorywarden(env: EnvInput, options: StorywardenOptions = {}): Storywarden {
  const dataDir = path.resolve(loadConfig(env).dataDir);
  const storage = openStorage(path.join(dataDir, 'codex-dm.sqlite'));
  const context: StorywardenContext = { env, options, dataDir, storage };

  return {
    listSystems: listSystemSummaries,
    listCampaigns: () => listCampaignSummaries(storage.repos),
    createCampaign: (input) => createCampaign(context, input),
    resumeCampaign: (campaignId) => resumeCampaign(context, campaignId),
    dispose() {
      if (storage.db.open) {
        storage.db.close();
      }
    }
  };
}
