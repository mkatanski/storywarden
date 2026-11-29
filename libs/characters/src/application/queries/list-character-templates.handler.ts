import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { summarizeModuleSheet } from '../../domain/character-summary';
import type { CharacterTemplateSummary } from '../../domain/character.types';
import { CharacterSheetFiles } from '../ports/character-sheet-files.port';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { ListCharacterTemplatesQuery } from './list-character-templates.query';

/**
 * Lists the template files of the campaign's pinned module and names each one as the module names
 * a character: its display name and summary come from the sheet through the module's mappings.
 */
@QueryHandler(ListCharacterTemplatesQuery)
export class ListCharacterTemplatesHandler implements IQueryHandler<ListCharacterTemplatesQuery> {
  constructor(
    private readonly systems: CharactersSystemSource,
    private readonly files: CharacterSheetFiles
  ) {}

  // The reads are synchronous: `promiseTry` turns their throw into the rejection the bus returns.
  execute({ campaign }: ListCharacterTemplatesQuery): Promise<CharacterTemplateSummary[]> {
    return promiseTry(() => {
      const system = this.systems.get(campaign.system);
      const templates = this.files.listTemplates({
        charactersRoot: system.templates?.charactersRoot,
        systemModuleId: system.id
      });

      return templates.map(({ templateId, source, sheet }) => {
        const { displayName, summary } = summarizeModuleSheet(
          { id: templateId, kind: 'player', moduleSheet: sheet },
          system.character.mappings
        );

        return { id: templateId, source, displayName, summary };
      });
    });
  }
}
