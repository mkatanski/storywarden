import { Command } from '@nestjs/cqrs';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import type { SheetRequester } from './reload-character.command';

/**
 * Write a character's module sheet to its campaign YAML file; with a session, log the export when
 * the player asked for it.
 */
export class ExportCharacterCommand extends Command<{ filePath: string }> {
  constructor(
    readonly campaign: CampaignContext,
    readonly session: SessionContext | null,
    readonly characterId: string,
    readonly requestedBy: SheetRequester
  ) {
    super();
  }
}
