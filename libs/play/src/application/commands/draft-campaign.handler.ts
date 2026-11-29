import path from 'node:path';
import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { WriteCampaignDraftCommand } from '@storywarden/campaigns';
import { AgentRuntime } from '@storywarden/core/ai';
import { DatabaseOptions } from '@storywarden/core/database';
import type { CampaignDraftResult } from '../api/views.types';
import { requireCampaign } from '../campaign-record';
import { createDraftGenerator } from '../studio/draft-agent';
import { DraftCampaignCommand } from './draft-campaign.command';

/**
 * Has the draft agent draft a seed in the campaign's play mode, then has the campaigns context
 * write it under `<dataDir>/campaigns/<campaignId>/` and promote it to the campaign's canon
 * (`WriteCampaignDraftCommand`, with its rollback and errors), then logs `campaign_drafted`. The
 * owner drafts between turns, so the entry belongs to no turn.
 */
@CommandHandler(DraftCampaignCommand)
export class DraftCampaignHandler implements ICommandHandler<DraftCampaignCommand> {
  constructor(
    private readonly database: DatabaseOptions,
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly agentRuntime: AgentRuntime
  ) {}

  async execute({ session, theme }: DraftCampaignCommand): Promise<CampaignDraftResult> {
    const { campaignId, sessionId } = session;
    const { playMode } = await requireCampaign(this.queryBus, campaignId);
    const draft = await createDraftGenerator(this.agentRuntime)({ theme, playMode });
    const written = await this.commandBus.execute(
      new WriteCampaignDraftCommand({
        rootDir: path.join(path.dirname(this.database.file), 'campaigns', campaignId),
        draft,
        promoteToCampaignId: campaignId
      })
    );

    this.eventLog.append(
      sessionId,
      'campaign_drafted',
      {
        canonEntryId: written.canonEntryId,
        canonPromoted: written.canonPromoted,
        files: written.files,
        slug: written.slug,
        theme,
        title: written.title
      },
      { visibility: 'public', turn: undefined }
    );

    return {
      title: written.title,
      slug: written.slug,
      files: written.files,
      canonPromoted: written.canonPromoted,
      canonEntryId: written.canonEntryId
    };
  }
}
