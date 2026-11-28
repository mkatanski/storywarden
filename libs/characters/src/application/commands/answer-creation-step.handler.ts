import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { CharacterCreation } from '../../domain/character-creation';
import type { CharacterCreationDraft } from '../../domain/character-creation.types';
import { CharacterCreationConfigs } from '../ports/character-creation-configs.port';
import { CharacterSchemas } from '../ports/character-schemas.port';
import { AnswerCreationStepCommand } from './answer-creation-step.command';

/** Applies the answer to the draft by the creation steps of the campaign's pinned module. */
@CommandHandler(AnswerCreationStepCommand)
export class AnswerCreationStepHandler implements ICommandHandler<AnswerCreationStepCommand> {
  constructor(
    private readonly schemas: CharacterSchemas,
    private readonly configs: CharacterCreationConfigs
  ) {}

  // The work is synchronous: `promiseTry` turns its throw into the rejection the bus returns.
  execute({
    campaign,
    draft,
    stepId,
    selection
  }: AnswerCreationStepCommand): Promise<CharacterCreationDraft> {
    return promiseTry(() => {
      const validator = this.schemas.validatorFor(campaign.system);
      const creation = new CharacterCreation(
        this.configs.configFor(campaign.system),
        (sheet, pendingTargets) => validator.validateDraft(sheet, pendingTargets)
      );

      return creation.answer(draft, stepId, selection);
    });
  }
}
