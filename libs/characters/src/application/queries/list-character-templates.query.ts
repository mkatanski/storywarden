import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CharacterTemplateSummary } from '../../domain/character.types';

/**
 * The character templates the campaign can import, by the ids `ImportCharacterCommand` takes: its
 * pinned module's bundled templates, then the data library's templates of that module.
 */
export class ListCharacterTemplatesQuery extends Query<CharacterTemplateSummary[]> {
  constructor(readonly campaign: CampaignContext) {
    super();
  }
}
