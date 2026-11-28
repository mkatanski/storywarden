import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { Session } from '../../domain/session';
import { SessionOfAnotherCampaignError } from '../../domain/session-of-another-campaign.error';
import { SessionRepository } from '../ports/session.repository';
import { EnsureSessionCommand } from './ensure-session.command';

/**
 * Refuses a session id another campaign's session holds. Starts the session when it does not
 * exist, gives it the default scene when it has none, writes what changed and publishes the
 * session's events. The writes run without a common transaction, a known gap (tracked as
 * SW-104).
 */
@CommandHandler(EnsureSessionCommand)
export class EnsureSessionHandler implements ICommandHandler<EnsureSessionCommand> {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ campaign, sessionId, title }: EnsureSessionCommand): Promise<void> {
    return promiseTry(() => {
      const { campaignId } = campaign;
      const existing = this.sessions.load(sessionId);

      if (existing && existing.campaignId !== campaignId) {
        throw new SessionOfAnotherCampaignError(sessionId, existing.campaignId);
      }

      const session = this.publisher.mergeObjectContext(
        existing ?? Session.start({ id: sessionId, campaignId, title })
      );

      if (!existing) {
        this.sessions.ensure({ id: sessionId, campaignId, title });
      }

      if (session.settleScene()) {
        this.sessions.setSceneState(sessionId, session.scene);
      }

      session.commit();
    });
  }
}
