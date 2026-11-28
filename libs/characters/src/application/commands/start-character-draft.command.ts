import { Command } from '@nestjs/cqrs';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import type { CharacterCreationSuggestion } from '../../domain/character-creation';
import type { CharacterCreationDraft } from '../../domain/character-creation.types';

/** Asks for the opening narrative and step of a new draft, from the player's seed prompt. */
export type SuggestCharacterCreation = (input: {
  seedPrompt: string;
}) => Promise<CharacterCreationSuggestion>;

/**
 * Open a character creation draft in the campaign, at the step `suggest` proposes for the seed
 * prompt, or the first one without it; with a session, log that creation started.
 */
export class StartCharacterDraftCommand extends Command<CharacterCreationDraft> {
  constructor(
    readonly campaign: CampaignContext,
    readonly session: SessionContext | null,
    readonly seedPrompt: string,
    readonly suggest: SuggestCharacterCreation | undefined
  ) {
    super();
  }
}
