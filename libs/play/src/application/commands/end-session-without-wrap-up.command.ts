import { Command } from '@nestjs/cqrs';
import type { CampaignNotFound, NoOpenSession, UseCaseResult } from '../api/results.types';
import type { SessionInfo } from '../api/views.types';

/**
 * End the campaign's open session at once, with no GM narrating a wrap-up, and answer the session
 * that ended. It is for a session that no live session plays, such as one whose opening keeps
 * failing: a client that plays the session ends it with the wrap-up (`WrapUpSessionCommand`, or
 * an external GM's wrap-up operations), so each client refuses this for the session it plays.
 */
export class EndSessionWithoutWrapUpCommand extends Command<
  UseCaseResult<SessionInfo, CampaignNotFound | NoOpenSession>
> {
  constructor(readonly campaignId: string) {
    super();
  }
}
