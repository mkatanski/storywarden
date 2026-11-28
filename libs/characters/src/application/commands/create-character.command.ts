import { Command } from '@nestjs/cqrs';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import type { CharacterCreationDraft } from '../../domain/character-creation.types';
import type { NewCharacterResult } from '../characters/new-characters';

/**
 * Write the player character a completed creation draft describes; with a session, log its
 * creation and its first reconciliation in its event log.
 */
export class CreateCharacterCommand extends Command<NewCharacterResult> {
  constructor(
    readonly campaign: CampaignContext,
    readonly session: SessionContext | null,
    readonly draft: CharacterCreationDraft
  ) {
    super();
  }
}
