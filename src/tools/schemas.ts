import * as z from 'zod';
import { runtimeSubjectKindSchema } from '../runtime-subjects/types.js';

/** Every required non-empty input string is trimmed first (spec IBC 2). */
export const nonEmptyStringInputSchema = z.string().trim().min(1);

/** Ids that accept numbers over MCP; every number, including `0`, becomes a string (IBC 4). */
export const stringOrNumberIdInputSchema = z
  .union([nonEmptyStringInputSchema, z.number()])
  .transform((value) => String(value));

/** Like `stringOrNumberIdInputSchema`, but numbers must be integers. */
export const stringOrIntIdInputSchema = z
  .union([nonEmptyStringInputSchema, z.number().int()])
  .transform((value) => String(value));

export const runtimeSubjectRefInputSchema = z
  .object({
    kind: runtimeSubjectKindSchema,
    id: nonEmptyStringInputSchema
  })
  .strict();

export const characterSubjectRefInputSchema = z.object({
  kind: z.literal('character'),
  id: nonEmptyStringInputSchema
});

export const packScopedRefInputSchema = z.object({
  kind: nonEmptyStringInputSchema,
  id: nonEmptyStringInputSchema
});

export const runtimeSubjectRefOutputSchema = z
  .object({
    kind: runtimeSubjectKindSchema,
    id: z.string().min(1)
  })
  .strict();

export const packScopedRefOutputSchema = z.object({
  kind: z.string().min(1),
  id: z.string().min(1)
});
