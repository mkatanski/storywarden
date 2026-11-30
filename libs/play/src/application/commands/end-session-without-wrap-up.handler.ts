import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { EndSessionCommand, GetCampaignQuery, GetOpenSessionQuery } from '@storywarden/campaigns';
import type { CampaignNotFound, NoOpenSession, UseCaseResult } from '../api/results.types';
import type { SessionInfo } from '../api/views.types';
import { campaignContextOf, sessionContextOf } from '../play-contexts';
import { EndSessionWithoutWrapUpCommand } from './end-session-without-wrap-up.command';

/** The entry that records a session ended without a wrap-up. */
const SESSION_ENDED_WITHOUT_WRAP_UP = 'session_ended_without_wrap_up';

/**
 * Reads the campaign and its open session (campaigns' `GetOpenSessionQuery`), logs
 * `session_ended_without_wrap_up` in that session, then ends it in the campaigns context, as a
 * failed wrap-up logs its failure before it ends the session. The entry has visibility
 * `owner_audit`, because the owner, not the story, ended the session, and no turn: no live session
 * plays the session, so none is in progress. It starts no turn and narrates nothing. A campaign
 * without an open session, or one that does not exist, writes nothing.
 */
@CommandHandler(EndSessionWithoutWrapUpCommand)
export class EndSessionWithoutWrapUpHandler implements ICommandHandler<EndSessionWithoutWrapUpCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository
  ) {}

  async execute({
    campaignId
  }: EndSessionWithoutWrapUpCommand): Promise<
    UseCaseResult<SessionInfo, CampaignNotFound | NoOpenSession>
  > {
    const campaign = await this.queryBus.execute(new GetCampaignQuery(campaignId));

    if (!campaign) {
      return { ok: false, error: { kind: 'campaign_not_found', campaignId } };
    }

    const campaignContext = campaignContextOf(campaign);
    const open = await this.queryBus.execute(new GetOpenSessionQuery(campaignContext));

    if (!open) {
      return { ok: false, error: { kind: 'no_open_session', campaignId } };
    }

    this.eventLog.append(
      open.id,
      SESSION_ENDED_WITHOUT_WRAP_UP,
      {},
      { visibility: 'owner_audit', turn: undefined }
    );
    await this.commandBus.execute(
      new EndSessionCommand(sessionContextOf(campaignContext, open.id, () => undefined))
    );

    return { ok: true, value: { id: open.id, title: open.title } };
  }
}
