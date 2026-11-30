import { Command } from '@nestjs/cqrs';
import type { CampaignNotFound, NoOpenSession, UseCaseResult } from '../api/results.types';
import type { SessionInfo } from '../api/views.types';

/**
 * End the campaign's open session at once, with no GM narrating a wrap-up, and answer the session
 * that ended. It is for a session that no live session plays, such as one whose opening keeps
 * failing: each client ends the session it plays with the wrap-up instead (`WrapUpSessionCommand`,
 * or an external GM's wrap-up operations), so it never dispatches this for that session.
 */
export class EndSessionWithoutWrapUpCommand extends Command<
  UseCaseResult<SessionInfo, CampaignNotFound | NoOpenSession>
> {
  constructor(readonly campaignId: string) {
    super();
  }
}
