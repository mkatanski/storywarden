import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import { SESSION_OPENING_COMPLETED } from '../commands/record-session-opening.command';
import type { OpeningKind } from '../live-session/live-session.types';
import { GetOpeningKindQuery } from './get-opening-kind.query';

/**
 * Looks in the session's event log for the `SESSION_OPENING_COMPLETED` entry that
 * `RecordSessionOpeningHandler` logs when an opening completes.
 */
@QueryHandler(GetOpeningKindQuery)
export class GetOpeningKindHandler implements IQueryHandler<GetOpeningKindQuery> {
  constructor(private readonly eventLog: EventLogRepository) {}

  // The read is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute({ session }: GetOpeningKindQuery): Promise<OpeningKind> {
    return promiseTry(() =>
      this.eventLog.hasEvent(session.sessionId, SESSION_OPENING_COMPLETED)
        ? 'resume'
        : 'new_session'
    );
  }
}
