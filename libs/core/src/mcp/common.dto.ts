import * as z from 'zod';
import { runtimeSubjectKindSchema } from '@storywarden/shared/domain';

/** Every required non-empty input string is trimmed first. */
export const nonEmptyStringInputSchema = z.string().trim().min(1);

/**
 * Ids that every caller of the registry may also pass as numbers; every number, including `0`,
 * becomes a string.
 */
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
 * What a character's sheet reload changed in its owned collection because the reloaded sheet no
 * longer allows it: the items moved back to carried, from where they were, and the powers
 * unprepared, each with the pinned module's reason.
 */
export const collectionReconciliationOutputSchema = z.object({
  itemsMovedToCarried: z.array(
    z.object({
      itemInstanceId: z.string().min(1),
      itemRef: packScopedRefOutputSchema,
      from: z.object({
        location: z.enum(['equipped', 'assigned']),
        assignmentKey: z.string().min(1).optional()
      }),
      reason: z.string().min(1)
    })
  ),
  removedPreparedPowers: z.array(
    z.object({ powerRef: packScopedRefOutputSchema, reason: z.string().min(1) })
  )
});

/**
 * Type guard over `schema.safeParse`: narrows `value` without replacing it with the parsed copy,
 * so keys the schema does not list survive: every caller of the registry gets a tool's result as
 * the handler returned it, the way the MCP server passes `structuredContent` through.
 */
export function matchesSchema<S extends z.ZodType>(
  schema: S,
  value: unknown
): value is z.output<S> {
  return schema.safeParse(value).success;
}
