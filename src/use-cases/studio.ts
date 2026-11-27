import { loadConfig, type EnvInput } from '#infra/config/env.js';
import { createCampaignStudio, type Storage } from '#composition/index.js';
import type { PlayMode, StudioService } from '#domains/campaign/index.js';
import { createAgentRuntime } from '#infra/ai/create-agent-runtime.js';
import type { AgentRuntime } from '#infra/ai/runtime.js';
import { createDraftGenerator } from './studio/draft-agent.js';
import {
  DEFAULT_CAMPAIGN_ID,
  DEFAULT_CAMPAIGN_NAME,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
} from './live-session/defaults.js';

type LocalStudioOptions = {
  autoPromote?: boolean;
  campaignId?: string;
  campaignName?: string;
  /** The runtime the draft agent runs on; defaults to the configured provider. */
  agentRuntime?: AgentRuntime;
  playMode?: PlayMode;
};

/**
 * The studio of one campaign on the caller's storage: drafts a campaign seed with the draft agent
 * and, unless `autoPromote` is false, promotes it to the campaign's canon. Ensures the campaign
 * row first, pinned to the live session's default module when it is new.
 */
export function createLocalStudio(
  storage: Storage,
  env: EnvInput,
  options: LocalStudioOptions
): StudioService {
  const config = loadConfig(env);
  const campaignId = options.campaignId ?? DEFAULT_CAMPAIGN_ID;

  // An existing campaign keeps its pinned module; a new one gets the live session's default.
  storage.campaign.campaigns.ensure({
    id: campaignId,
    name: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
    playMode: options.playMode ?? 'solo',
    systemModuleId: DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
    systemModuleVersion: DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
  });

  return createCampaignStudio(storage, {
    campaignId,
    generateDraft: createDraftGenerator(options.agentRuntime ?? createAgentRuntime(config.ai)),
    autoPromote: options.autoPromote !== false
  }).studioService;
}
