import { Command } from '@nestjs/cqrs';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import type { NewCharacterResult } from '../characters/new-characters';

/**
 * Import a copy of a character template into the campaign as a new player character; with a
 * session, log the import and the character's first reconciliation in its event log.
 */
export class ImportCharacterCommand extends Command<NewCharacterResult> {
  constructor(
    readonly campaign: CampaignContext,
    readonly session: SessionContext | null,
    readonly templateId: string
  ) {
    super();
  }
}
