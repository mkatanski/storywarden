import { Query } from '@nestjs/cqrs';
import type { SessionRecord } from '../../domain/session.types';

/** The session `sessionId`, which must exist. */
export class GetSessionQuery extends Query<SessionRecord> {
  constructor(readonly sessionId: string) {
    super();
  }
}
