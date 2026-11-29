import { setPointer } from '@storywarden/shared/util';
import type {
  CharacterCreationDraft,
  CreationConfig,
  CreationOptionView
} from './character-creation.types';
import { CreationStepError } from './creation-step.error';
import { CreationStepHasNoOptionsError } from './creation-step-has-no-options.error';

/** What a suggestion opens a new draft with: its narrative, and the step and prompt to start at. */
export type CharacterCreationSuggestion = {
  narrative?: Record<string, unknown>;
  stepPrompt?: string;
  suggestedStepId?: string;
};

/**
 * Checks a draft's sheet against the module's character schema, ignoring the parts that the
 * pending steps' targets still fill.
 */
export type ValidateDraftSheet = (
  sheet: Record<string, unknown>,
  pendingTargets: string[]
) => Record<string, unknown>;

type CreationStep = CreationConfig['steps'][number];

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

/** The options of `step` that an answer names, or none at a step that takes a freeform value. */
function optionsOf(step: CreationStep | null): CreationOptionView[] {
  return (step?.options ?? []).map(({ id, label }) => ({ id, label }));
}

function applyChoiceOperations(
  sheet: Record<string, unknown>,
  option: CreationStep['options'][number]
) {
  return option.apply.reduce(
    (currentSheet, operation) => setPointer(currentSheet, operation.path, operation.value),
    sheet
  );
}

/**
 * The prompt-assisted character creation of a pinned module: a draft opens at a step, takes one
 * step's option or freeform value at a time, in order, and is complete when no step remains. Each
 * sheet is checked against the module's character schema, except for the parts later steps fill.
 */
export class CharacterCreation {
  constructor(
    private readonly config: CreationConfig,
    private readonly validateDraft: ValidateDraftSheet
  ) {}

  /** A new draft, at the suggested step or the first one, with the base sheet and the suggestion's narrative. */
  start(draftId: string, suggestion: CharacterCreationSuggestion): CharacterCreationDraft {
    const firstStep = this.config.steps.at(0) ?? null;
    const suggestedStep = suggestion.suggestedStepId
      ? (this.config.steps.find((step) => step.id === suggestion.suggestedStepId) ?? null)
      : null;
    const activeStep = suggestedStep ?? firstStep;
    const sheet = this.validateDraft(
      createBaseSheet(suggestion.narrative),
      this.pendingTargets(activeStep?.id ?? null)
    );

    return {
      draftId,
      sheet,
      currentStepId: activeStep?.id ?? null,
      completedStepIds: [],
      nextPrompt: suggestion.stepPrompt ?? activeStep?.prompt ?? null,
      nextOptions: optionsOf(activeStep)
    };
  }

  /**
   * The draft after choosing `optionId` at its current step; `CreationStepHasNoOptionsError` for a
   * step that takes a freeform value.
   */
  applyChoice(
    draft: CharacterCreationDraft,
    stepId: string,
    optionId: string
  ): CharacterCreationDraft {
    const step = this.currentStep(draft, stepId);

    if (step.options.length === 0) {
      throw new CreationStepHasNoOptionsError(stepId);
    }

    const option = step.options.find((entry) => entry.id === optionId);

    if (!option) {
      throw CreationStepError.unknownOption(
        stepId,
        optionId,
        step.options.map(({ id }) => id)
      );
    }

    return this.advance(draft, step, applyChoiceOperations(draft.sheet, option));
  }

  /** The draft after giving `value` at its current step, which must take a freeform value. */
  applyValue(
    draft: CharacterCreationDraft,
    stepId: string,
    value: unknown
  ): CharacterCreationDraft {
    const step = this.currentStep(draft, stepId);

    if (step.options.length > 0) {
      throw CreationStepError.freeformNotAccepted(stepId);
    }

    if (!step.target) {
      throw CreationStepError.missingTarget(stepId);
    }

    return this.advance(draft, step, setPointer(draft.sheet, step.target, value));
  }

  /**
   * The draft after the player's answer at its current step: the option it names, or, at a step
   * that takes a freeform value, the answer itself.
   */
  answer(draft: CharacterCreationDraft, stepId: string, selection: string): CharacterCreationDraft {
    try {
      return this.applyChoice(draft, stepId, selection);
    } catch (error) {
      if (!(error instanceof CreationStepHasNoOptionsError)) {
        throw error;
      }

      return this.applyValue(draft, stepId, selection);
    }
  }

  private currentStep(draft: CharacterCreationDraft, stepId: string): CreationStep {
    if (draft.currentStepId !== stepId) {
      throw CreationStepError.notAtStep(stepId);
    }

    const step = this.config.steps.find((entry) => entry.id === stepId);

    if (!step) {
      throw CreationStepError.unknownStep(stepId);
    }

    return step;
  }

  private advance(
    draft: CharacterCreationDraft,
    step: CreationStep,
    sheet: Record<string, unknown>
  ): CharacterCreationDraft {
    const nextStep = this.config.steps.at(this.stepIndex(step.id) + 1) ?? null;
    const nextSheet = this.validateDraft(sheet, this.pendingTargets(nextStep?.id ?? null));

    return {
      ...draft,
      sheet: nextSheet,
      currentStepId: nextStep?.id ?? null,
      completedStepIds: [...draft.completedStepIds, step.id],
      nextPrompt: nextStep?.prompt ?? null,
      nextOptions: optionsOf(nextStep)
    };
  }

  private stepIndex(stepId: string): number {
    const index = this.config.steps.findIndex((step) => step.id === stepId);

    if (index < 0) {
      throw CreationStepError.unknownStep(stepId);
    }

    return index;
  }

  /** The targets of the steps from `currentStepId` on, which the draft still fills. */
  private pendingTargets(currentStepId: string | null): string[] {
    if (!currentStepId) {
      return [];
    }

    return this.config.steps
      .slice(this.stepIndex(currentStepId))
      .flatMap((step) => (step.target ? [step.target] : []));
  }
}
