import { CampaignStudioModule, type CampaignStudioScope } from '#domains/campaign/index.js';
import type { Storage } from './storage.js';

/**
 * Builds the campaign studio module on the app scope. It needs a campaign id and a draft
 * generator, not the pinned system module, so it stands apart from `createCampaignRuntime`.
 */
export function createCampaignStudio(
  storage: Storage,
  scope: CampaignStudioScope
): CampaignStudioModule {
  return new CampaignStudioModule(scope, storage.campaign);
}
