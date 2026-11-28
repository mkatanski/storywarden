import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { setPointer } from '@storywarden/shared/util';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CharacterCreationDraft, CreationConfig } from '../../domain/character-creation.types';
import { CreationStepHasNoOptionsError } from '../../domain/creation-step-has-no-options.error';
import { CharacterCreationConfigs } from '../ports/character-creation-configs.port';
import { CharacterSchemas } from '../ports/character-schemas.port';

export type CharacterCreationSuggestion = {
  narrative?: Record<string, unknown>;
  stepPrompt?: string;
  suggestedStepId?: string;
};

/** Asks for the opening narrative and step of a new draft, from the player's seed prompt. */
export type SuggestCharacterCreation = (input: {
  seedPrompt: string;
}) => Promise<CharacterCreationSuggestion>;

function createBaseSheet(narrative?: Record<string, unknown>) {
  return {
    identity: {
      name: 'Unnamed',
      archetype: ''
    },
    narrative: {
      origin: '',
      ...(narrative ?? {})
    },
    mechanics: {
      core: {}
    }
  };
}

function applyChoiceOperations(
  sheet: Record<string, unknown>,
  option: CreationConfig['steps'][number]['options'][number]
) {
  return option.apply.reduce(
    (currentSheet, operation) => setPointer(currentSheet, operation.path, operation.value),
    sheet
  );
}

function getStepIndex(config: CreationConfig, stepId: string) {
  return config.steps.findIndex((step) => step.id === stepId);
}

function getNextStep(config: CreationConfig, stepId: string) {
  const currentIndex = getStepIndex(config, stepId);

  if (currentIndex < 0) {
    throw new Error(`Unknown creation step: ${stepId}`);
  }

  return config.steps.at(currentIndex + 1) ?? null;
}

function buildPendingTargets(config: CreationConfig, currentStepId: string | null) {
  if (!currentStepId) {
    return [] as string[];
  }

  const startIndex = getStepIndex(config, currentStepId);

  if (startIndex < 0) {
    throw new Error(`Unknown creation step: ${currentStepId}`);
  }

  return config.steps.slice(startIndex).flatMap((step) => (step.target ? [step.target] : []));
}

/** A draft's step to apply, and the option the player chose for it. */
export type ApplyCreationChoiceInput = {
  draft: CharacterCreationDraft;
  stepId: string;
  optionId: string;
};

/** A draft's step to apply, and the freeform value the player gave for it. */
export type ApplyCreationValueInput = {
  draft: CharacterCreationDraft;
  stepId: string;
  value: unknown;
};

const noSuggestion: SuggestCharacterCreation = () => Promise.resolve({});

/**
 * Runs the prompt-assisted character creation of the campaign's pinned module: starts a draft
 * from a suggestion, then applies one step's option or freeform value at a time. Each sheet is
 * checked against the module's character schema, except for the parts that later steps still
 * fill.
 */
@Injectable()
export class CharacterCreationService {
  constructor(
    private readonly schemas: CharacterSchemas,
    private readonly configs: CharacterCreationConfigs
  ) {}

  /** Starts a draft; without `suggest` it opens at the first step with the base sheet. */
  async startDraft(
    campaign: CampaignContext,
    input: { seedPrompt: string; suggest?: SuggestCharacterCreation }
  ): Promise<CharacterCreationDraft> {
    const validator = this.schemas.validatorFor(campaign.system);
    const config = this.configs.configFor(campaign.system);
    const suggest = input.suggest ?? noSuggestion;
    const suggestion = await suggest({ seedPrompt: input.seedPrompt });
    const firstStep = config.steps.at(0) ?? null;
    const suggestedStep = suggestion.suggestedStepId
      ? (config.steps.find((step) => step.id === suggestion.suggestedStepId) ?? null)
      : null;
    const activeStep = suggestedStep ?? firstStep;
    const sheet = validator.validateDraft(
      createBaseSheet(suggestion.narrative),
      buildPendingTargets(config, activeStep?.id ?? null)
    );

    return {
      draftId: randomUUID(),
      sheet,
      currentStepId: activeStep?.id ?? null,
      completedStepIds: [],
      nextPrompt: suggestion.stepPrompt ?? activeStep?.prompt ?? null
    };
  }

  applyChoice(campaign: CampaignContext, input: ApplyCreationChoiceInput): CharacterCreationDraft {
    const validator = this.schemas.validatorFor(campaign.system);
    const config = this.configs.configFor(campaign.system);

    if (input.draft.currentStepId !== input.stepId) {
      throw new Error(`Creation draft is not at step "${input.stepId}"`);
    }

    const step = config.steps.find((entry) => entry.id === input.stepId);

    if (!step) {
      throw new Error(`Unknown creation step: ${input.stepId}`);
    }

    if (step.options.length === 0) {
      throw new CreationStepHasNoOptionsError(input.stepId);
    }

    const option = step.options.find((entry) => entry.id === input.optionId);

    if (!option) {
      throw new Error(`Unknown option "${input.optionId}" for step "${input.stepId}"`);
    }

    const nextStep = getNextStep(config, step.id);
    const nextSheet = validator.validateDraft(
      applyChoiceOperations(input.draft.sheet, option),
      buildPendingTargets(config, nextStep?.id ?? null)
    );

    return {
      ...input.draft,
      sheet: nextSheet,
      currentStepId: nextStep?.id ?? null,
      completedStepIds: [...input.draft.completedStepIds, step.id],
      nextPrompt: nextStep?.prompt ?? null
    };
  }

  applyValue(campaign: CampaignContext, input: ApplyCreationValueInput): CharacterCreationDraft {
    const validator = this.schemas.validatorFor(campaign.system);
    const config = this.configs.configFor(campaign.system);

    if (input.draft.currentStepId !== input.stepId) {
      throw new Error(`Creation draft is not at step "${input.stepId}"`);
    }

    const step = config.steps.find((entry) => entry.id === input.stepId);

    if (!step) {
      throw new Error(`Unknown creation step: ${input.stepId}`);
    }

    if (step.options.length > 0) {
      throw new Error(`Creation step does not accept freeform values: ${input.stepId}`);
    }

    if (!step.target) {
      throw new Error(`Creation step is missing a target: ${input.stepId}`);
    }

    const nextStep = getNextStep(config, step.id);
    const nextSheet = validator.validateDraft(
      setPointer(input.draft.sheet, step.target, input.value),
      buildPendingTargets(config, nextStep?.id ?? null)
    );

    return {
      ...input.draft,
      sheet: nextSheet,
      currentStepId: nextStep?.id ?? null,
      completedStepIds: [...input.draft.completedStepIds, step.id],
      nextPrompt: nextStep?.prompt ?? null
    };
  }
}
