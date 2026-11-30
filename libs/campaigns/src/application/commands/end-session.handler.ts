import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import type { Session } from '../../domain/session';
import { SessionRepository } from '../ports/session.repository';
import { EndSessionCommand } from './end-session.command';

/**
 * Has the session end in one transaction: loads it, closes its row when it was open and logs the
 * command's entry, if it has one, with no turn; then publishes `SessionEndedEvent` and answers
 * true. Loading in the transaction sees a session that another connection closed meanwhile as
 * closed. A session ends once, so a second command, or one for a missing session, writes, logs and
 * publishes nothing, and answers false; so does one whose writes fail, which roll back together.
 */
@CommandHandler(EndSessionCommand)
export class EndSessionHandler implements ICommandHandler<EndSessionCommand> {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly sessions: SessionRepository,
    private readonly eventLog: EventLogRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session: { sessionId }, entry }: EndSessionCommand): Promise<boolean> {
    return promiseTry(() => {
      const ended = this.transactions.run((): Session | null => {
        const loaded = this.sessions.load(sessionId);

        if (!loaded) {
          return null;
        }

        const session = this.publisher.mergeObjectContext(loaded);

        if (!session.end()) {
          return null;
        }

        this.sessions.close(sessionId);

        if (entry) {
          this.eventLog.append(sessionId, entry.kind, entry.payload, {
            visibility: entry.visibility,
            turn: undefined
          });
        }

        return session;
      });

      ended?.commit();

      return ended !== null;
    });
  }
}
