import { randomUUID } from 'node:crypto';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { SuggestCharacterCreation } from '../application/commands/start-character-draft.command';
import type { CharactersSystemSource } from '../application/ports/characters-system-source.port';
import { CharacterCreation } from '../domain/character-creation';
import type { CharacterCreationDraft } from '../domain/character-creation.types';
import { FileSystemCharacterCreationConfigs } from '../infrastructure/file-system-character-creation-configs';
import { FileSystemCharacterSchemas } from '../infrastructure/file-system-character-schemas';

/**
 * The creation rules (`CharacterCreation`) of the modules a system source serves, over each
 * module's character schema and creation config files, for specs that walk a module's creation
 * steps one kind of answer at a time.
 */
export class ModuleCharacterCreation {
  private readonly schemas: FileSystemCharacterSchemas;
  private readonly configs: FileSystemCharacterCreationConfigs;

  constructor(systems: CharactersSystemSource) {
    this.schemas = new FileSystemCharacterSchemas(systems);
    this.configs = new FileSystemCharacterCreationConfigs(systems);
  }

  /** A new draft, opened as `suggest` proposes for the seed prompt, or at the first step. */
  async startDraft(
    campaign: CampaignContext,
    input: { seedPrompt: string; suggest?: SuggestCharacterCreation }
  ): Promise<CharacterCreationDraft> {
    const creation = this.creationOf(campaign);
    const suggestion = input.suggest ? await input.suggest({ seedPrompt: input.seedPrompt }) : {};

    return creation.start(randomUUID(), suggestion);
  }

  applyChoice(
    campaign: CampaignContext,
    input: { draft: CharacterCreationDraft; stepId: string; optionId: string }
  ): CharacterCreationDraft {
    return this.creationOf(campaign).applyChoice(input.draft, input.stepId, input.optionId);
  }

  applyValue(
    campaign: CampaignContext,
    input: { draft: CharacterCreationDraft; stepId: string; value: unknown }
  ): CharacterCreationDraft {
    return this.creationOf(campaign).applyValue(input.draft, input.stepId, input.value);
  }

  private creationOf(campaign: CampaignContext): CharacterCreation {
    const validator = this.schemas.validatorFor(campaign.system);

    return new CharacterCreation(this.configs.configFor(campaign.system), (sheet, pendingTargets) =>
      validator.validateDraft(sheet, pendingTargets)
    );
  }
}
