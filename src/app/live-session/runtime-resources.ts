import { loadPinnedSystemModule } from '#system-modules/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '#system-modules/module-root.js';
import { loadCampaignPolicy } from '#domains/campaign/policy/policy-loader.js';
import {
  buildGmEnginePolicy,
  buildGmPolicySummary
} from '#domains/campaign/policy/policy-summary.js';
import { resolvePromptBundle } from '#gm/prompts/prompt-resolver.js';
import type { Storage } from '#composition/index.js';
import { buildCampaignDir, toDirectoryUrl } from '#domains/campaign/campaign-files.js';
import { DEFAULT_PROMPT_FRAGMENTS } from './defaults.js';

type PersistedCampaignConfig = {
  systemModuleId: string;
  systemModuleVersion: string;
  locale: string;
  activePolicyVersion: number;
};

/** Loads the pinned system module, the active policy file and the prompt bundle of a campaign. */
export function loadCampaignRuntimeResources(input: {
  campaign: PersistedCampaignConfig;
  campaignId: string;
  dataDir: string;
}) {
  const campaignDir = buildCampaignDir(input.dataDir, input.campaignId);
  const system = loadPinnedSystemModule(
    DEFAULT_SYSTEMS_ROOT,
    input.campaign.systemModuleId,
    input.campaign.systemModuleVersion
  );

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
  campaigns: Storage['repos']['campaigns'];
  campaignId: string;
  dataDir: string;
};

/** Reloads the resources from the campaign row as it is now, so policy activation takes effect. */
export function loadCurrentCampaignRuntimeResources(deps: CurrentCampaignResourcesDeps) {
  const { campaigns, campaignId, dataDir } = deps;
  const campaign = campaigns.get(campaignId);

  if (!campaign) {
    throw new Error(`Missing campaign: ${campaignId}`);
  }

  return loadCampaignRuntimeResources({
    campaign,
    campaignId,
    dataDir
  });
}
