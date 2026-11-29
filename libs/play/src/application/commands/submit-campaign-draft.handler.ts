import path from 'node:path';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { WriteCampaignDraftCommand } from '@storywarden/campaigns';
import { DatabaseOptions } from '@storywarden/core/database';
import type { CampaignDraftResult } from '../api/views.types';
import { acceptCampaignDraft } from '../studio/campaign-draft';
import { requireDraftTheme } from '../studio/campaign-draft-theme';
import { SubmitCampaignDraftCommand } from './submit-campaign-draft.command';

/**
 * Refuses a blank theme, checks the submitted draft and slugs its title (`acceptCampaignDraft`),
 * then has the campaigns context write it under `<dataDir>/campaigns/<campaignId>/` and promote
 * it to the campaign's canon (`WriteCampaignDraftCommand`, with its rollback and errors), then
 * logs `campaign_drafted`. The owner drafts between turns, so the entry belongs to no turn.
 */
@CommandHandler(SubmitCampaignDraftCommand)
export class SubmitCampaignDraftHandler implements ICommandHandler<SubmitCampaignDraftCommand> {
  constructor(
    private readonly database: DatabaseOptions,
    private readonly commandBus: CommandBus,
    private readonly eventLog: EventLogRepository
  ) {}

  async execute({
    session,
    theme,
    draft: submission
  }: SubmitCampaignDraftCommand): Promise<CampaignDraftResult> {
    const { campaignId, sessionId } = session;
    const draftTheme = requireDraftTheme(theme);
    const draft = acceptCampaignDraft(submission);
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
        theme: draftTheme,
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
