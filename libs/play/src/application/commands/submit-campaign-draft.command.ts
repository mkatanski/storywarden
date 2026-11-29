import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CampaignDraftResult } from '../api/views.types';

/**
 * Check the campaign draft a model wrote for `theme` from its brief (`GetCampaignDraftBriefQuery`),
 * write it into the campaign's folder and its canon, and record `campaign_drafted` in the session.
 * `draft` is whatever the model returned: a submission that is not a draft writes nothing and
 * fails with the one no-draft error, whatever is wrong with it. The theme is trimmed; a blank one
 * is refused.
 */
export class SubmitCampaignDraftCommand extends Command<CampaignDraftResult> {
  constructor(
    readonly session: SessionContext,
    readonly theme: string,
    readonly draft: unknown
  ) {
    super();
  }
}
