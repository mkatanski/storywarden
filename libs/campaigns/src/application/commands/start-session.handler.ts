import { randomUUID } from 'node:crypto';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { Session } from '../../domain/session';
import { SessionRepository } from '../ports/session.repository';
import { StartSessionCommand, type StartedSession } from './start-session.command';

/**
 * Resumes the campaign's open session when it has one. Otherwise starts the next session, writes
 * its row, then the recap and the scene it carried over from the newest session before it, and
 * publishes `SessionStartedEvent`. The writes run without a common transaction, a known gap
 * (tracked as SW-104).
 */
@CommandHandler(StartSessionCommand)
export class StartSessionHandler implements ICommandHandler<StartSessionCommand> {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ campaign }: StartSessionCommand): Promise<StartedSession> {
    return promiseTry(() => {
      const { campaignId } = campaign;
      const open = this.sessions.getLatestOpenByCampaign(campaignId);

      if (open) {
        return { sessionId: open.id, title: open.title, resumed: true };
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

      session.commit();

      return { sessionId: session.id, title: session.title, resumed: false };
    });
  }
}
