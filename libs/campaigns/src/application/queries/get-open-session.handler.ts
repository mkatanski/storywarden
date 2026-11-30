import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { SessionRecord } from '../../domain/session.types';
import { SessionRepository } from '../ports/session.repository';
import { GetOpenSessionQuery } from './get-open-session.query';

/** Reads the campaign's newest open session, as starting a session picks it up. */
@QueryHandler(GetOpenSessionQuery)
export class GetOpenSessionHandler implements IQueryHandler<GetOpenSessionQuery> {
  constructor(private readonly sessions: SessionRepository) {}

  execute({ campaign }: GetOpenSessionQuery): Promise<SessionRecord | null> {
    return promiseTry(() => this.sessions.getLatestOpenByCampaign(campaign.campaignId));
  }
}
