import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { Session } from '../../domain/session';
import { SessionOfAnotherCampaignError } from '../../domain/session-of-another-campaign.error';
import { SessionRepository } from '../ports/session.repository';
import { EnsureSessionCommand } from './ensure-session.command';

/**
 * Refuses a session id another campaign's session holds. Starts the session when it does not
 * exist, gives it the default scene when it has none, and writes what changed in one transaction,
 * so a scene that cannot be written leaves no session behind; then publishes the session's events.
 */
@CommandHandler(EnsureSessionCommand)
export class EnsureSessionHandler implements ICommandHandler<EnsureSessionCommand> {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly sessions: SessionRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ campaign, sessionId, title }: EnsureSessionCommand): Promise<void> {
    return promiseTry(() => {
      const { campaignId } = campaign;
      const session = this.transactions.run(() => {
        const existing = this.sessions.load(sessionId);

        if (existing && existing.campaignId !== campaignId) {
          throw new SessionOfAnotherCampaignError(sessionId, existing.campaignId);
        }

        const ensured = this.publisher.mergeObjectContext(
          existing ?? Session.start({ id: sessionId, campaignId, title })
        );

        if (!existing) {
          this.sessions.ensure({ id: sessionId, campaignId, title });
        }

        if (ensured.settleScene()) {
          this.sessions.setSceneState(sessionId, ensured.scene);
        }

        return ensured;
      });

      session.commit();
    });
  }
}
