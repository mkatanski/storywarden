import { Command } from '@nestjs/cqrs';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import type { ReloadCharacterResult } from '../characters/campaign-sheets';

/**
 * Who asks for a change of a character's sheet file: the player, whose request the session's event
 * log announces, or the GM through a tool, whose request it does not.
 */
export type SheetRequester = 'player' | 'gm';

/**
 * Read a character's campaign YAML file back as its next sheet version; with a session, log the
 * reconciliation, after the reload itself when the player asked for it.
 */
export class ReloadCharacterCommand extends Command<ReloadCharacterResult> {
  constructor(
    readonly campaign: CampaignContext,
    readonly session: SessionContext | null,
    readonly characterId: string,
    readonly requestedBy: SheetRequester
  ) {
    super();
  }
}
