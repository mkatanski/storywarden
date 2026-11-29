import { Query } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { GmSessionBrief } from '../live-session/gm/gm-brief';

/**
 * The brief a GM takes the session up with: the standing instructions every turn of the session
 * is narrated under, against the campaign's active policy, and the session's recap and recent
 * dialogue. It writes nothing.
 */
export class GetGmSessionBriefQuery extends Query<GmSessionBrief> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
