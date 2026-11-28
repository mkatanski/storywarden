import type { GameSystemRegistry } from '@storywarden/game-systems';
import {
  type CampaignRepository,
  loadCampaignPolicy,
  buildGmEnginePolicy,
  buildGmPolicySummary,
  buildCampaignDir,
  toDirectoryUrl
} from '@storywarden/campaigns';
import { DEFAULT_PROMPT_FRAGMENTS } from './defaults';
import { resolvePromptBundle } from '../../infrastructure/prompt-bundle.loader';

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
    promptBundle: resolvePromptBundle({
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
};

/** Reloads the resources from the campaign row as it is now, so policy activation takes effect. */
export function loadCurrentCampaignRuntimeResources(deps: CurrentCampaignResourcesDeps) {
  const { campaigns, campaignId, dataDir, systems } = deps;
  const campaign = campaigns.get(campaignId);

  if (!campaign) {
    throw new Error(`Missing campaign: ${campaignId}`);
  }

  return loadCampaignRuntimeResources({
    campaign,
    campaignId,
    dataDir,
    systems
  });
}
