import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import {
  EndSessionCommand,
  GetCampaignQuery,
  GetOpenSessionQuery,
  type SessionEndEntry
} from '@storywarden/campaigns';
import type { CampaignNotFound, NoOpenSession, UseCaseResult } from '../api/results.types';
import type { SessionInfo } from '../api/views.types';
import { campaignContextOf, sessionContextOf } from '../play-contexts';
import { EndSessionWithoutWrapUpCommand } from './end-session-without-wrap-up.command';

/**
 * The entry that records a session ended without a wrap-up: for the owner's audit, because the
 * owner, not the story, ended the session.
 */
const ENDED_WITHOUT_WRAP_UP: SessionEndEntry = {
  kind: 'session_ended_without_wrap_up',
  payload: {},
  visibility: 'owner_audit'
};

/**
 * Reads the campaign and its open session (campaigns' `GetOpenSessionQuery`), then ends that
 * session with campaigns' `EndSessionCommand`, which logs `session_ended_without_wrap_up` in the
 * transaction that closes it, so the entry exists exactly when the session ended. No live session
 * plays the session, so no turn is in progress and the entry carries none. It starts no turn and
 * narrates nothing. A campaign that does not exist, or has no open session, writes nothing, and so
 * does a session that closed between the read and the end: none of them ended a session here.
 */
@CommandHandler(EndSessionWithoutWrapUpCommand)
export class EndSessionWithoutWrapUpHandler implements ICommandHandler<EndSessionWithoutWrapUpCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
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

    const noOpenSession: UseCaseResult<SessionInfo, NoOpenSession> = {
      ok: false,
      error: { kind: 'no_open_session', campaignId }
    };
    const campaignContext = campaignContextOf(campaign);
    const open = await this.queryBus.execute(new GetOpenSessionQuery(campaignContext));

    if (!open) {
      return noOpenSession;
    }

    const ended = await this.commandBus.execute(
      new EndSessionCommand(
        sessionContextOf(campaignContext, open.id, () => undefined),
        ENDED_WITHOUT_WRAP_UP
      )
    );

    // A session that closed since it was read ended elsewhere, not here.
    return ended ? { ok: true, value: { id: open.id, title: open.title } } : noOpenSession;
  }
}
