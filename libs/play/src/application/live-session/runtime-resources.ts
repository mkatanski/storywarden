import type { GameSystemRegistry } from '@storywarden/game-systems';
import {
  type CampaignRepository,
  loadCampaignPolicy,
  buildGmEnginePolicy,
  buildGmPolicySummary,
  buildCampaignDir,
  toDirectoryUrl
} from '@storywarden/campaigns';
import type { PromptBundles } from '../ports/prompt-bundles.port';
import { DEFAULT_PROMPT_FRAGMENTS } from './defaults';

type PersistedCampaignConfig = {
  systemModuleId: string;
  systemModuleVersion: string;
  locale: string;
  activePolicyVersion: number;
};

/**
 * The pinned system module (from the registry, which loads it once), the active policy file and
 * the prompt bundle of a campaign.
 */
export function loadCampaignRuntimeResources(input: {
  campaign: PersistedCampaignConfig;
  campaignId: string;
  dataDir: string;
  systems: GameSystemRegistry;
  promptBundles: PromptBundles;
}) {
  const campaignDir = buildCampaignDir(input.dataDir, input.campaignId);
  const { systemModuleId, systemModuleVersion } = input.campaign;
  const system = input.systems.get({ systemModuleId, systemModuleVersion });

  const policy = loadCampaignPolicy({
    campaignDir: toDirectoryUrl(campaignDir),
    version: input.campaign.activePolicyVersion
  });

  return {
    policy,
    enginePolicy: buildGmEnginePolicy(policy),
    policySummary: buildGmPolicySummary(policy),
    promptBundle: input.promptBundles.resolve({
      campaignDir: toDirectoryUrl(campaignDir),
      locale: policy.engine.locale,
      modulePromptsRoot: toDirectoryUrl(system.promptsRoot),
      defaultLocale: system.defaultLocale,
      fragments: DEFAULT_PROMPT_FRAGMENTS
    }),
    system
  };
}

export type CampaignRuntimeResources = ReturnType<typeof loadCampaignRuntimeResources>;

export type CurrentCampaignResourcesDeps = {
  campaigns: CampaignRepository;
  campaignId: string;
  dataDir: string;
  systems: GameSystemRegistry;
  promptBundles: PromptBundles;
};

/** Reloads the resources from the campaign row as it is now, so policy activation takes effect. */
export function loadCurrentCampaignRuntimeResources(deps: CurrentCampaignResourcesDeps) {
  const { campaigns, campaignId } = deps;
  const campaign = campaigns.get(campaignId);

  if (!campaign) {
    throw new Error(`Missing campaign: ${campaignId}`);
  }

  return loadCampaignRuntimeResources({ ...deps, campaign });
}
