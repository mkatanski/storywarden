import { randomUUID } from 'node:crypto';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { Session } from '../../domain/session';
import { SessionRepository } from '../ports/session.repository';
import { StartSessionCommand, type StartedSession } from './start-session.command';

/**
 * Resumes the campaign's open session when it has one. Otherwise starts the next session and
 * writes its row, then the recap and the scene it carried over from the newest session before it,
 * in one transaction, so a carry-over that cannot be written leaves no session behind; then
 * publishes `SessionStartedEvent`.
 */
@CommandHandler(StartSessionCommand)
export class StartSessionHandler implements ICommandHandler<StartSessionCommand> {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly sessions: SessionRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ campaign }: StartSessionCommand): Promise<StartedSession> {
    return promiseTry(() => {
      const { session, started } = this.transactions.run(() =>
        this.resumeOrStart(campaign.campaignId)
      );

      session?.commit();

      return started;
    });
  }

  /** The open session, resumed, or the next one, written; `session` is `null` when resumed. */
  private resumeOrStart(campaignId: string): { session: Session | null; started: StartedSession } {
    const open = this.sessions.getLatestOpenByCampaign(campaignId);

    if (open) {
      return { session: null, started: { sessionId: open.id, title: open.title, resumed: true } };
    }

    // Without an open session, the newest session comes first.
    const earlier = this.sessions.listByCampaign(campaignId);
    const newest = earlier.at(0);
    const session = this.publisher.mergeObjectContext(
      Session.start({
        id: randomUUID(),
        campaignId,
        title: Session.numberedTitle(earlier.length + 1),
        previous: (newest && this.sessions.load(newest.id)) ?? undefined
      })
    );

    this.sessions.create({ id: session.id, campaignId, title: session.title });

    if (session.recap) {
      this.sessions.updateRecap(session.id, session.recap);
    }

    if (session.hasStoredScene) {
      this.sessions.setSceneState(session.id, session.scene);
    }

    return { session, started: { sessionId: session.id, title: session.title, resumed: false } };
  }
}
