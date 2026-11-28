import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import {
  projectNarrativeContext,
  type NarrativeContextPacket
} from '../../domain/read-models/narrative-context.read-model';
import { NarrativeStateStore } from '../narrative-state-store';
import { GetNarrativeContextQuery } from './get-narrative-context.query';

/** Projects the campaign's narrative state into the context packet's narrative section. */
@QueryHandler(GetNarrativeContextQuery)
export class GetNarrativeContextHandler implements IQueryHandler<GetNarrativeContextQuery> {
  constructor(private readonly states: NarrativeStateStore) {}

  execute({ campaign, input }: GetNarrativeContextQuery): Promise<NarrativeContextPacket> {
    return promiseTry(() =>
      projectNarrativeContext(campaign.campaignId, this.states.list(campaign), input)
    );
  }
}
