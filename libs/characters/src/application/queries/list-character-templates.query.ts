import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CharacterTemplateListing } from '../../domain/character.types';

/**
 * The character templates the campaign can import, by the ids `ImportCharacterCommand` takes: its
 * pinned module's bundled templates, then the data library's templates of that module; and apart,
 * the template files that do not read, so one broken file hides no other template.
 */
export class ListCharacterTemplatesQuery extends Query<CharacterTemplateListing> {
  constructor(readonly campaign: CampaignContext) {
    super();
  }
}
