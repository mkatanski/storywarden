import path from 'node:path';
import { loadPinnedSystemModule } from '#system-modules/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '#system-modules/module-root.js';
import {
  createCampaignRuntime,
  openStorage,
  type CampaignRuntimeInput
} from '#composition/index.js';

/**
 * Character onboarding services for the shell, before the campaign has any session. Built from the
 * campaign level of the shared runtime.
 */
export function createCampaignServices(input: {
  dataDir: string;
  campaignId: string;
  advancementDerivedStateLookup?: Record<string, unknown>;
  generateCharacterSuggestion?: CampaignRuntimeInput['generateCharacterSuggestion'];
}) {
  const storage = openStorage(path.join(input.dataDir, 'codex-dm.sqlite'));
  const campaign = storage.repos.campaigns.get(input.campaignId);

  if (!campaign) {
    throw new Error(`Missing campaign: ${input.campaignId}`);
  }

  const { characterService, creationService, characterScope } = createCampaignRuntime(storage, {
    campaign,
    system: loadPinnedSystemModule(
      DEFAULT_SYSTEMS_ROOT,
      campaign.systemModuleId,
      campaign.systemModuleVersion
    ),
    advancementDerivedStateLookup: input.advancementDerivedStateLookup,
    generateCharacterSuggestion: input.generateCharacterSuggestion
  });

  return {
    campaign,
    characterService,
    creationService,
    listPlayableCharacters: characterScope.listPlayableSummaries
  };
}

export type CampaignServices = ReturnType<typeof createCampaignServices>;
