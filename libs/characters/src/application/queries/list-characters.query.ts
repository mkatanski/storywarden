import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CharacterSummary } from '../../domain/character.types';

/** The summaries of the campaign's characters, or of its player characters only, oldest first. */
export class ListCharactersQuery extends Query<CharacterSummary[]> {
  constructor(
    readonly campaign: CampaignContext,
    readonly which: 'all' | 'playable'
  ) {
    super();
  }
}
