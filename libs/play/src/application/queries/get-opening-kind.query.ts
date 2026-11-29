import { Query } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { OpeningKind } from '../live-session/live-session.types';

/**
 * How the session's next opening is narrated: `resume` once an opening of the session completed,
 * so the player has seen the session open; `new_session` before that, also after openings that
 * failed.
 */
export class GetOpeningKindQuery extends Query<OpeningKind> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
