import { loadConfig, type EnvInput } from '@storywarden/core/config';
import type { PlayMode, StudioService } from '@storywarden/campaigns';
import { createAgentRuntime, type AgentRuntime } from '@storywarden/core/ai';
import { createDraftGenerator } from './studio/draft-agent';
import {
  DEFAULT_CAMPAIGN_ID,
  DEFAULT_CAMPAIGN_NAME,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
} from './live-session/defaults';
import type { AppScope } from './scopes';

type LocalStudioOptions = {
  autoPromote?: boolean;
  campaignId?: string;
  campaignName?: string;
  /** The runtime the draft agent runs on; defaults to the configured provider. */
  agentRuntime?: AgentRuntime;
  playMode?: PlayMode;
};

/**
 * The studio of one campaign on the caller's app scope: drafts a campaign seed with the draft agent
 * and, unless `autoPromote` is false, promotes it to the campaign's canon. Ensures the campaign
 * row first, pinned to the live session's default module when it is new.
 */
export function createLocalStudio(
  appScope: AppScope,
  env: EnvInput,
  options: LocalStudioOptions
): StudioService {
  const config = loadConfig(env);
  const campaignId = options.campaignId ?? DEFAULT_CAMPAIGN_ID;

  // An existing campaign keeps its pinned module; a new one gets the live session's default.
  appScope.campaign.campaigns.ensure({
    id: campaignId,
    name: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
    playMode: options.playMode ?? 'solo',
    systemModuleId: DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
    systemModuleVersion: DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
  });

  return appScope.createCampaignStudio({
    campaignId,
    generateDraft: createDraftGenerator(options.agentRuntime ?? createAgentRuntime(config.ai)),
    autoPromote: options.autoPromote !== false
  }).studioService;
}
