import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { summarizeModuleSheet } from '../../domain/character-summary';
import type { CharacterTemplateListing } from '../../domain/character.types';
import { CharacterSheetFiles } from '../ports/character-sheet-files.port';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { ListCharacterTemplatesQuery } from './list-character-templates.query';

/**
 * Lists the template files of the campaign's pinned module and names each one as the module names
 * a character: its display name and summary come from the sheet through the module's mappings. A
 * file that does not read is listed apart, with its error, which names the file.
 */
@QueryHandler(ListCharacterTemplatesQuery)
export class ListCharacterTemplatesHandler implements IQueryHandler<ListCharacterTemplatesQuery> {
  constructor(
    private readonly systems: CharactersSystemSource,
    private readonly files: CharacterSheetFiles
  ) {}

  // The reads are synchronous: `promiseTry` turns their throw into the rejection the bus returns.
  execute({ campaign }: ListCharacterTemplatesQuery): Promise<CharacterTemplateListing> {
    return promiseTry(() => {
      const system = this.systems.get(campaign.system);
      const { templates, unreadable } = this.files.listTemplates({
        charactersRoot: system.templates?.charactersRoot,
        systemModuleId: system.id
      });

      return {
        templates: templates.map(({ templateId, source, sheet }) => {
          const { displayName, summary } = summarizeModuleSheet(
            { id: templateId, kind: 'player', moduleSheet: sheet },
            system.character.mappings
          );

          return { id: templateId, source, displayName, summary };
        }),
        unreadable: unreadable.map(({ templateId, source, error }) => ({
          id: templateId,
          source,
          error
        }))
      };
    });
  }
}
