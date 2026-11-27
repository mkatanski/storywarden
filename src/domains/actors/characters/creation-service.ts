import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import YAML from 'yaml';
import { z } from 'zod';
import { safeJsonPointerPathSchema, setPointer } from '#shared/json-pointer.js';
import type { CharacterCreationDraft } from './creation-types.js';
import { CreationStepHasNoOptionsError } from './creation-errors.js';
import {
  createCharacterSchemaValidator,
  type CharacterSchemaValidator
} from './schema-validator.js';

export const creationOperationSchema = z
  .object({
    op: z.literal('set'),
    path: safeJsonPointerPathSchema,
    value: z.unknown()
  })
  .strict();

export const creationOptionSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    apply: z.array(creationOperationSchema).default([])
  })
  .strict();

export const creationStepSchema = z
  .object({
    id: z.string().min(1),
    prompt: z.string().min(1),
    target: safeJsonPointerPathSchema,
    options: z.array(creationOptionSchema).default([])
  })
  .strict();

export const creationConfigSchema = z
  .object({
    type: z.literal('prompt_assisted'),
    steps: z.array(creationStepSchema)
  })
  .strict();

/** A system module's prompt-assisted creation steps, as `creation/character.yaml` declares them. */
export type CreationConfig = z.infer<typeof creationConfigSchema>;

type CharacterCreationSuggestion = {
  narrative?: Record<string, unknown>;
  stepPrompt?: string;
  suggestedStepId?: string;
};

/** Asks for the opening narrative and step of a new draft, from the player's seed prompt. */
type SuggestCharacterCreation = (input: {
  seedPrompt: string;
}) => Promise<CharacterCreationSuggestion>;

type CharacterCreationServiceInput = {
  system: {
    character: {
      creationPath: string;
      schemaPath: string;
    };
  };
  suggest: SuggestCharacterCreation;
};

/** Reads the creation config at `creationPath` and checks it against `creationConfigSchema`. */
export function loadCharacterCreationConfig(creationPath: string): CreationConfig {
  return creationConfigSchema.parse(YAML.parse(fs.readFileSync(creationPath, 'utf8')));
}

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

/**
 * Runs a system module's prompt-assisted character creation: starts a draft from a suggestion,
 * then applies one step's option or freeform value at a time. Each sheet is checked against the
 * character schema, except for the parts that later steps still fill.
 */
export class CharacterCreationService {
  constructor(
    private readonly config: CreationConfig,
    private readonly validator: CharacterSchemaValidator,
    private readonly suggest: SuggestCharacterCreation
  ) {}

  async startDraft(input: { seedPrompt: string }): Promise<CharacterCreationDraft> {
    const suggestion = await this.suggest({ seedPrompt: input.seedPrompt });
    const firstStep = this.config.steps.at(0) ?? null;
    const suggestedStep = suggestion.suggestedStepId
      ? (this.config.steps.find((step) => step.id === suggestion.suggestedStepId) ?? null)
      : null;
    const activeStep = suggestedStep ?? firstStep;
    const sheet = this.validator.validateDraft(
      createBaseSheet(suggestion.narrative),
      buildPendingTargets(this.config, activeStep?.id ?? null)
    );

    return {
      draftId: randomUUID(),
      sheet,
      currentStepId: activeStep?.id ?? null,
      completedStepIds: [],
      nextPrompt: suggestion.stepPrompt ?? activeStep?.prompt ?? null
    };
  }

  applyChoice(input: {
    draft: CharacterCreationDraft;
    stepId: string;
    optionId: string;
  }): CharacterCreationDraft {
    if (input.draft.currentStepId !== input.stepId) {
      throw new Error(`Creation draft is not at step "${input.stepId}"`);
    }

    const step = this.config.steps.find((entry) => entry.id === input.stepId);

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

    const nextStep = getNextStep(this.config, step.id);
    const nextSheet = this.validator.validateDraft(
      applyChoiceOperations(input.draft.sheet, option),
      buildPendingTargets(this.config, nextStep?.id ?? null)
    );

    return {
      ...input.draft,
      sheet: nextSheet,
      currentStepId: nextStep?.id ?? null,
      completedStepIds: [...input.draft.completedStepIds, step.id],
      nextPrompt: nextStep?.prompt ?? null
    };
  }

  applyValue(input: {
    draft: CharacterCreationDraft;
    stepId: string;
    value: unknown;
  }): CharacterCreationDraft {
    if (input.draft.currentStepId !== input.stepId) {
      throw new Error(`Creation draft is not at step "${input.stepId}"`);
    }

    const step = this.config.steps.find((entry) => entry.id === input.stepId);

    if (!step) {
      throw new Error(`Unknown creation step: ${input.stepId}`);
    }

    if (step.options.length > 0) {
      throw new Error(`Creation step does not accept freeform values: ${input.stepId}`);
    }

    if (!step.target) {
      throw new Error(`Creation step is missing a target: ${input.stepId}`);
    }

    const nextStep = getNextStep(this.config, step.id);
    const nextSheet = this.validator.validateDraft(
      setPointer(input.draft.sheet, step.target, input.value),
      buildPendingTargets(this.config, nextStep?.id ?? null)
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

/**
 * Migration wrapper for SW-65: composition and tests still call it. It reads the creation config
 * and the character schema, which the constructor may not. Removed with the other `createX` wrappers.
 */
export function createCharacterCreationService(
  input: CharacterCreationServiceInput
): CharacterCreationService {
  return new CharacterCreationService(
    loadCharacterCreationConfig(input.system.character.creationPath),
    createCharacterSchemaValidator(input.system.character.schemaPath),
    input.suggest
  );
}
