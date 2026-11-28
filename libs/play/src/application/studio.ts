import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  EnsureCampaignCommand,
  WriteCampaignDraftCommand,
  type PlayMode,
  type WrittenCampaignDraft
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

/** What a studio drafts a campaign for, and the folder the draft's own folder is written under. */
export type GenerateCampaignInput = { rootDir: string; theme: string; playMode: PlayMode };

/** The studio of one campaign: writes a campaign draft for a theme under a folder. */
export type LocalStudio = {
  generateCampaign(input: GenerateCampaignInput): Promise<WrittenCampaignDraft>;
};

/**
 * The studio of each campaign: drafts a campaign seed with the draft agent, then writes it with
 * the campaigns context's `WriteCampaignDraftCommand`, which promotes it to the campaign's canon
 * unless `autoPromote` is false.
 */
@Injectable()
export class LocalStudios {
  constructor(private readonly commandBus: CommandBus) {}

  /**
   * The studio of one campaign. Ensures the campaign first, pinned to the live session's default
   * module when it is new.
   */
  async create(options: LocalStudioOptions): Promise<LocalStudio> {
    const campaignId = options.campaignId ?? DEFAULT_CAMPAIGN_ID;

    // An existing campaign keeps its pinned module; a new one gets the live session's default.
    await this.commandBus.execute(
      new EnsureCampaignCommand({
        id: campaignId,
        name: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
        playMode: options.playMode ?? 'solo',
        pin: {
          systemModuleId: DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
          systemModuleVersion: DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
        }
      })
    );

    const generateDraft = createDraftGenerator(options.agentRuntime);
    const promoteToCampaignId = options.autoPromote === false ? undefined : campaignId;

    return {
      generateCampaign: async ({ rootDir, theme, playMode }) => {
        const draft = await generateDraft({ theme, playMode });

        return this.commandBus.execute(
          new WriteCampaignDraftCommand({ rootDir, draft, promoteToCampaignId })
        );
      }
    };
  }
}
