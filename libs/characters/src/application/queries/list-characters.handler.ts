import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { CharacterSummary } from '../../domain/character.types';
import { CharacterScope } from '../characters/character-scope';
import { ListCharactersQuery } from './list-characters.query';

/** Reads the stored summaries of the characters in the campaign's scope. */
@QueryHandler(ListCharactersQuery)
export class ListCharactersHandler implements IQueryHandler<ListCharactersQuery> {
  constructor(private readonly scope: CharacterScope) {}

  // The reads are synchronous: `promiseTry` turns their throw into the rejection the bus returns.
  execute({ campaign, which }: ListCharactersQuery): Promise<CharacterSummary[]> {
    return promiseTry(() =>
      which === 'playable'
        ? this.scope.listPlayableSummaries(campaign)
        : this.scope.listSummaries(campaign)
    );
  }
}
