import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { SessionRecord } from '../../domain/session.types';

/**
 * The campaign's open session, the one `StartSessionCommand` picks up, or null when it has none.
 */
export class GetOpenSessionQuery extends Query<SessionRecord | null> {
  constructor(readonly campaign: CampaignContext) {
    super();
  }
}
