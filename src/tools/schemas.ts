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

export const characterSummaryOutputSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  displayName: z.string().min(1),
  summary: z.array(z.string()),
  sourceLibraryId: z.string().min(1).optional()
});

/**
 * Type guard over `schema.safeParse`: narrows `value` without replacing it with the parsed copy,
 * so keys the schema does not list survive, the way MCP passes `structuredContent` through.
 */
export function matchesSchema<S extends z.ZodType>(
  schema: S,
  value: unknown
): value is z.output<S> {
  return schema.safeParse(value).success;
}
