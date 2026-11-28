import { Injectable } from '@nestjs/common';
import {
  CampaignRepository,
  StudioService,
  type GenerateCampaignInput,
  type GeneratedCampaign,
  type PlayMode
} from '@storywarden/campaigns';
import type { AgentRuntime } from '@storywarden/core/ai';
import { createDraftGenerator } from './studio/draft-agent';
import {
  DEFAULT_CAMPAIGN_ID,
  DEFAULT_CAMPAIGN_NAME,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
} from './live-session/defaults';

export type LocalStudioOptions = {
  autoPromote?: boolean;
  campaignId?: string;
  campaignName?: string;
  /** The runtime the draft agent runs on. */
  agentRuntime: AgentRuntime;
  playMode?: PlayMode;
};

/** The studio of one campaign: writes a campaign draft for a theme under a folder. */
export type LocalStudio = {
  generateCampaign(
    input: Pick<GenerateCampaignInput, 'rootDir' | 'theme' | 'playMode'>
  ): Promise<GeneratedCampaign>;
};

/**
 * The studio of each campaign: drafts a campaign seed with the draft agent and, unless
 * `autoPromote` is false, promotes it to the campaign's canon through the campaigns
 * `StudioService`.
 */
@Injectable()
export class LocalStudios {
  constructor(
    private readonly campaigns: CampaignRepository,
    private readonly studioService: StudioService
  ) {}

  /**
   * The studio of one campaign. Ensures the campaign row first, pinned to the live session's
   * default module when it is new.
   */
  create(options: LocalStudioOptions): LocalStudio {
    const campaignId = options.campaignId ?? DEFAULT_CAMPAIGN_ID;

    // An existing campaign keeps its pinned module; a new one gets the live session's default.
    this.campaigns.ensure({
      id: campaignId,
      name: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
      playMode: options.playMode ?? 'solo',
      systemModuleId: DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
      systemModuleVersion: DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
    });

    const generateDraft = createDraftGenerator(options.agentRuntime);
    const promoteToCampaignId = options.autoPromote === false ? undefined : campaignId;

    return {
      generateCampaign: (input) =>
        this.studioService.generateCampaign({ ...input, generateDraft, promoteToCampaignId })
    };
  }
}
