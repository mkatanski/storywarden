import { randomUUID } from 'node:crypto';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { CharacterCreation } from '../../domain/character-creation';
import type { CharacterCreationDraft } from '../../domain/character-creation.types';
import { CharacterCreationConfigs } from '../ports/character-creation-configs.port';
import { CharacterSchemas } from '../ports/character-schemas.port';
import {
  StartCharacterDraftCommand,
  type SuggestCharacterCreation
} from './start-character-draft.command';

const noSuggestion: SuggestCharacterCreation = () => Promise.resolve({});

/**
 * Asks for the suggestion, which the draft does not depend on being fresh, then opens the draft
 * and, with a session, logs `character_creation_started`. A draft is not stored, so it publishes
 * nothing.
 */
@CommandHandler(StartCharacterDraftCommand)
export class StartCharacterDraftHandler implements ICommandHandler<StartCharacterDraftCommand> {
  constructor(
    private readonly schemas: CharacterSchemas,
    private readonly configs: CharacterCreationConfigs,
    private readonly eventLog: EventLogRepository
  ) {}

  async execute({
    campaign,
    session,
    seedPrompt,
    suggest
  }: StartCharacterDraftCommand): Promise<CharacterCreationDraft> {
    const validator = this.schemas.validatorFor(campaign.system);
    const creation = new CharacterCreation(
      this.configs.configFor(campaign.system),
      (sheet, pendingTargets) => validator.validateDraft(sheet, pendingTargets)
    );
    const suggestion = await (suggest ?? noSuggestion)({ seedPrompt });
    const draft = creation.start(randomUUID(), suggestion);

    if (session) {
      this.eventLog.append(
        session.sessionId,
        'character_creation_started',
        { currentStepId: draft.currentStepId, draftId: draft.draftId },
        { visibility: 'public', turn: session.turn }
      );
    }

    return draft;
  }
}
