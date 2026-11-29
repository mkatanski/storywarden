import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import { CampaignSheets } from '../characters/campaign-sheets';
import { CharacterScope } from '../characters/character-scope';
import { ExportCharacterCommand } from './export-character.command';

/**
 * Writes the sheet of a character in the campaign's scope to its campaign YAML file and, with a
 * session, logs `character_exported` in the turn in progress when the player asked for it. The
 * character does not change, so it publishes nothing.
 */
@CommandHandler(ExportCharacterCommand)
export class ExportCharacterHandler implements ICommandHandler<ExportCharacterCommand> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly sheets: CampaignSheets,
    private readonly eventLog: EventLogRepository
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute(command: ExportCharacterCommand): Promise<{ filePath: string }> {
    return promiseTry(() => this.export(command));
  }

  private export({ campaign, session, characterId, requestedBy }: ExportCharacterCommand): {
    filePath: string;
  } {
    this.scope.require(campaign, characterId);

    const { filePath } = this.sheets.export(campaign, characterId);

    if (session && requestedBy === 'player') {
      this.eventLog.append(
        session.sessionId,
        'character_exported',
        { characterId, filePath },
        { visibility: 'public', turn: session.turn }
      );
    }

    return { filePath };
  }
}
