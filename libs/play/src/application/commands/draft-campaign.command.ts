import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CampaignDraftResult } from '../api/views.types';

/**
 * Draft a campaign seed for `theme` with the studio's own draft agent, and submit it as an
 * external model would: write it into the campaign's folder and its canon, and record
 * `campaign_drafted` in the session.
 */
export class DraftCampaignCommand extends Command<CampaignDraftResult> {
  constructor(
    readonly session: SessionContext,
    readonly theme: string
  ) {
    super();
  }
}
