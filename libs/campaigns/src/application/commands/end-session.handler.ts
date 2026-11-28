import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { SessionRepository } from '../ports/session.repository';
import { EndSessionCommand } from './end-session.command';

/**
 * Has the session end, closes its row when it was open and publishes `SessionEndedEvent`; a
 * session ends once, so a second command writes and publishes nothing.
 */
@CommandHandler(EndSessionCommand)
export class EndSessionHandler implements ICommandHandler<EndSessionCommand> {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session: { sessionId } }: EndSessionCommand): Promise<void> {
    return promiseTry(() => {
      const loaded = this.sessions.load(sessionId);

      if (!loaded) {
        return;
      }

      const session = this.publisher.mergeObjectContext(loaded);

      if (session.end()) {
        this.sessions.close(sessionId);
      }

      session.commit();
    });
  }
}
