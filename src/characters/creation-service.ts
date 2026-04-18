import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Ajv, type ErrorObject } from 'ajv';
import YAML from 'yaml';
import { z } from 'zod';
import { setPointer } from './json-pointer.js';
import type { CharacterCreationDraft } from './creation-types.js';

const creationOperationSchema = z
  .object({
    op: z.literal('set'),
    path: z.string().min(1),
    value: z.unknown()
  })
  .strict();

const creationOptionSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    apply: z.array(creationOperationSchema).default([])
  })
  .strict();

const creationStepSchema = z
  .object({
    id: z.string().min(1),
    prompt: z.string().min(1),
    target: z.string().min(1).optional(),
    options: z.array(creationOptionSchema).default([])
  })
  .strict();

const creationConfigSchema = z
  .object({
    type: z.literal('prompt_assisted'),
    steps: z.array(creationStepSchema)
  })
  .strict();

type CreationConfig = z.infer<typeof creationConfigSchema>;

type CharacterCreationSuggestion = {
  narrative?: Record<string, unknown>;
  stepPrompt?: string;
  suggestedStepId?: string;
};

type CharacterCreationServiceInput = {
  system: {
    character: {
      creationPath: string;
      schemaPath: string;
    };
  };
  suggest: (input: { seedPrompt: string }) => Promise<CharacterCreationSuggestion>;
};

function readCreationConfig(creationPath: string): CreationConfig {
  return creationConfigSchema.parse(
    YAML.parse(fs.readFileSync(creationPath, 'utf8'))
  );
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
    },
    resources: {
      stamina: {
        current: 6,
        max: 6
      }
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
  ) as Record<string, unknown>;
}

function getStepIndex(config: CreationConfig, stepId: string) {
  return config.steps.findIndex((step) => step.id === stepId);
}

function getNextStep(config: CreationConfig, stepId: string) {
  const currentIndex = getStepIndex(config, stepId);

  if (currentIndex < 0) {
    throw new Error(`Unknown creation step: ${stepId}`);
  }

  return config.steps[currentIndex + 1] ?? null;
}

function pointerRelation(left: string, right: string) {
  if (!left || !right) {
    return left === right;
  }

  return (
    left === right ||
    left.startsWith(`${right}/`) ||
    right.startsWith(`${left}/`)
  );
}

function buildPendingTargets(config: CreationConfig, currentStepId: string | null) {
  if (!currentStepId) {
    return [] as string[];
  }

  const startIndex = getStepIndex(config, currentStepId);

  if (startIndex < 0) {
    throw new Error(`Unknown creation step: ${currentStepId}`);
  }

  return config.steps
    .slice(startIndex)
    .flatMap((step) => (step.target ? [step.target] : []));
}

function formatValidationErrors(errors: ErrorObject[]) {
  return errors
    .map((error) => `${error.instancePath || '/'} ${error.message ?? 'invalid'}`)
    .join('; ');
}

function isPendingError(error: ErrorObject, pendingTargets: string[]) {
  const errorPaths =
    error.keyword === 'required'
      ? [
          `${error.instancePath || ''}/${String(
            (error.params as { missingProperty: string }).missingProperty
          )}`.replace(/\/+/g, '/')
        ]
      : [error.instancePath || ''];

  return errorPaths.some((errorPath) =>
    pendingTargets.some((pendingTarget) => pointerRelation(errorPath, pendingTarget))
  );
}

function createDraftValidator(schemaPath: string) {
  const ajv = new Ajv({
    allErrors: true,
    strict: true
  });
  const schema = YAML.parse(fs.readFileSync(schemaPath, 'utf8')) as Record<string, unknown>;
  const validate = ajv.compile(schema);

  return (sheet: unknown, pendingTargets: string[]) => {
    if (validate(sheet)) {
      return sheet as Record<string, unknown>;
    }

    const errors = (validate.errors ?? []).filter(
      (error) => !isPendingError(error, pendingTargets)
    );

    if (errors.length === 0) {
      return sheet as Record<string, unknown>;
    }

    throw new Error(`Character sheet validation failed: ${formatValidationErrors(errors)}`);
  };
}

export function createCharacterCreationService(input: CharacterCreationServiceInput) {
  const config = readCreationConfig(input.system.character.creationPath);
  const validateDraft = createDraftValidator(input.system.character.schemaPath);

  return {
    async startDraft(inputValue: { seedPrompt: string }): Promise<CharacterCreationDraft> {
      const suggestion = await input.suggest({ seedPrompt: inputValue.seedPrompt });
      const firstStep = config.steps[0] ?? null;
      const suggestedStep = suggestion.suggestedStepId
        ? config.steps.find((step) => step.id === suggestion.suggestedStepId) ?? null
        : null;
      const activeStep = suggestedStep ?? firstStep;
      const sheet = validateDraft(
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
    },
    applyChoice(inputValue: {
      draft: CharacterCreationDraft;
      stepId: string;
      optionId: string;
    }): CharacterCreationDraft {
      if (inputValue.draft.currentStepId !== inputValue.stepId) {
        throw new Error(
          `Creation draft is not at step "${inputValue.stepId}"`
        );
      }

      const step = config.steps.find((entry) => entry.id === inputValue.stepId);

      if (!step) {
        throw new Error(`Unknown creation step: ${inputValue.stepId}`);
      }

      if (step.options.length === 0) {
        throw new Error(`Creation step does not support options: ${inputValue.stepId}`);
      }

      const option = step.options.find((entry) => entry.id === inputValue.optionId);

      if (!option) {
        throw new Error(
          `Unknown option "${inputValue.optionId}" for step "${inputValue.stepId}"`
        );
      }

      const nextStep = getNextStep(config, step.id);
      const nextSheet = validateDraft(
        applyChoiceOperations(inputValue.draft.sheet, option),
        buildPendingTargets(config, nextStep?.id ?? null)
      );

      return {
        ...inputValue.draft,
        sheet: nextSheet,
        currentStepId: nextStep?.id ?? null,
        completedStepIds: [...inputValue.draft.completedStepIds, step.id],
        nextPrompt: nextStep?.prompt ?? null
      };
    },
    applyValue(inputValue: {
      draft: CharacterCreationDraft;
      stepId: string;
      value: unknown;
    }): CharacterCreationDraft {
      if (inputValue.draft.currentStepId !== inputValue.stepId) {
        throw new Error(
          `Creation draft is not at step "${inputValue.stepId}"`
        );
      }

      const step = config.steps.find((entry) => entry.id === inputValue.stepId);

      if (!step) {
        throw new Error(`Unknown creation step: ${inputValue.stepId}`);
      }

      if (step.options.length > 0) {
        throw new Error(`Creation step does not accept freeform values: ${inputValue.stepId}`);
      }

      if (!step.target) {
        throw new Error(`Creation step is missing a target: ${inputValue.stepId}`);
      }

      const nextStep = getNextStep(config, step.id);
      const nextSheet = validateDraft(
        setPointer(inputValue.draft.sheet, step.target, inputValue.value),
        buildPendingTargets(config, nextStep?.id ?? null)
      );

      return {
        ...inputValue.draft,
        sheet: nextSheet,
        currentStepId: nextStep?.id ?? null,
        completedStepIds: [...inputValue.draft.completedStepIds, step.id],
        nextPrompt: nextStep?.prompt ?? null
      };
    }
  };
}
