import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { SessionNotFoundError } from '../../domain/session-not-found.error';
import { SessionRepository } from '../ports/session.repository';
import { UpdateRecapCommand } from './update-recap.command';

/**
 * Has the session add the exchange to its recap as the recap is at that moment, saves the new
 * recap and publishes `RecapUpdatedEvent`. The one write is a single statement, so it needs no
 * transaction.
 */
@CommandHandler(UpdateRecapCommand)
export class UpdateRecapHandler implements ICommandHandler<UpdateRecapCommand> {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session: { sessionId }, exchange }: UpdateRecapCommand): Promise<void> {
    return promiseTry(() => {
      const loaded = this.sessions.load(sessionId);

      if (!loaded) {
        throw new SessionNotFoundError(sessionId);
      }

      const session = this.publisher.mergeObjectContext(loaded);

      this.sessions.updateRecap(
        sessionId,
        session.recordExchange(exchange.playerInput, exchange.gmResponse)
      );
      session.commit();
    });
  }
}
