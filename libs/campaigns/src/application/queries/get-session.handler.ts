import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { SessionNotFoundError } from '../../domain/session-not-found.error';
import type { SessionRecord } from '../../domain/session.types';
import { SessionRepository } from '../ports/session.repository';
import { GetSessionQuery } from './get-session.query';

/**
 * Reads the session's row. Every reader needs the session it names, so a missing one fails with
 * `SessionNotFoundError`.
 */
@QueryHandler(GetSessionQuery)
export class GetSessionHandler implements IQueryHandler<GetSessionQuery> {
  constructor(private readonly sessions: SessionRepository) {}

  execute({ sessionId }: GetSessionQuery): Promise<SessionRecord> {
    return promiseTry(() => {
      const session = this.sessions.get(sessionId);

      if (!session) {
        throw new SessionNotFoundError(sessionId);
      }

      return session;
    });
  }
}
