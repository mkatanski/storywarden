import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { NarrativeStateSnapshot } from '../../domain/narrative-state.types';
import { NarrativeStateStore } from '../narrative-state-store';
import { ListNarrativeStateQuery } from './list-narrative-state.query';

/** Reads the campaign's rows of each category, most recently updated first. */
@QueryHandler(ListNarrativeStateQuery)
export class ListNarrativeStateHandler implements IQueryHandler<ListNarrativeStateQuery> {
  constructor(private readonly states: NarrativeStateStore) {}

  execute({ campaign }: ListNarrativeStateQuery): Promise<NarrativeStateSnapshot> {
    return promiseTry(() => this.states.list(campaign));
  }
}
