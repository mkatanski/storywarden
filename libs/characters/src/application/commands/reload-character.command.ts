import { Command } from '@nestjs/cqrs';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import type { ReloadCharacterResult } from '../characters/campaign-sheets';
import type { SheetRequester } from './sheet-requester';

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
