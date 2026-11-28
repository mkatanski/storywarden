import { Command } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CharacterCreationDraft } from '../../domain/character-creation.types';

/**
 * Answer a draft's current step in the campaign: the option `selection` names, or, at a step that
 * takes a freeform value, `selection` itself. The draft that results is the answer; nothing is
 * stored.
 */
export class AnswerCreationStepCommand extends Command<CharacterCreationDraft> {
  constructor(
    readonly campaign: CampaignContext,
    readonly draft: CharacterCreationDraft,
    readonly stepId: string,
    readonly selection: string
  ) {
    super();
  }
}
