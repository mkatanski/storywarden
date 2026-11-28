import { z } from 'zod';
import { safeJsonPointerPathSchema } from '@storywarden/shared/util';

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

export type CharacterCreationDraft = {
  draftId: string;
  sheet: Record<string, unknown>;
  currentStepId: string | null;
  completedStepIds: string[];
  nextPrompt: string | null;
};
