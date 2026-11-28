import { z } from 'zod';
import { visibilitySchema } from '@storywarden/shared/domain';

const narrativeDefinitionIdSchema = z.string().trim().min(1);
const detailSchemaDocumentSchema = z.union([z.boolean(), z.record(z.string(), z.unknown())]);

export const narrativeRefKindSchema = z.enum(['character', 'npc', 'location', 'campaign']);

function validateVisibilityOverridePolicy(
  value: {
    allowVisibilityOverride?: boolean;
    allowedVisibilityOverrides?: unknown[];
  },
  ctx: z.RefinementCtx
) {
  if (
    value.allowVisibilityOverride !== undefined &&
    value.allowedVisibilityOverrides !== undefined
  ) {
    ctx.addIssue({
      code: 'custom',
      message: 'Only one visibility override mechanism may be declared'
    });
  }
}

const visibilityOverridePolicySchema = z
  .object({
    allowVisibilityOverride: z.boolean().optional(),
    allowedVisibilityOverrides: z.array(visibilitySchema).min(1).optional()
  })
  .strict();

const relationshipKindSchema = z
  .object({
    id: narrativeDefinitionIdSchema,
    sourceKinds: z.array(narrativeRefKindSchema).min(1),
    targetKinds: z.array(narrativeRefKindSchema).min(1),
    directional: z.boolean(),
    valueMode: z.enum(['none', 'integer', 'rank']).default('none'),
    defaultVisibility: visibilitySchema
  })
  .and(visibilityOverridePolicySchema)
  .superRefine(validateVisibilityOverridePolicy);

const consequenceKindSchema = z
  .object({
    id: narrativeDefinitionIdSchema,
    subjectKinds: z.array(narrativeRefKindSchema).min(1),
    targetKinds: z.array(narrativeRefKindSchema).min(1),
    scopes: z.array(z.enum(['scene', 'session', 'campaign'])).min(1),
    detailSchema: z.string().min(1),
    defaultVisibility: visibilitySchema
  })
  .and(visibilityOverridePolicySchema)
  .superRefine(validateVisibilityOverridePolicy);

const threadKindSchema = z
  .object({
    id: narrativeDefinitionIdSchema,
    subjectKinds: z.array(narrativeRefKindSchema).min(1),
    targetKinds: z.array(narrativeRefKindSchema).min(1),
    defaultVisibility: visibilitySchema
  })
  .and(visibilityOverridePolicySchema)
  .superRefine(validateVisibilityOverridePolicy);

function addDuplicateIdIssues(
  items: Array<{ id: string }>,
  kindLabel: string,
  ctx: z.RefinementCtx
) {
  const firstSeen = new Map<string, number>();

  items.forEach((item, index) => {
    const firstIndex = firstSeen.get(item.id);

    if (firstIndex === undefined) {
      firstSeen.set(item.id, index);
      return;
    }

    ctx.addIssue({
      code: 'custom',
      path: [kindLabel, index, 'id'],
      message: `Duplicate ${kindLabel.slice(0, -1)} id "${item.id}" first seen at ${kindLabel}[${firstIndex}].id`
    });
  });
}

export const narrativeDefinitionsDocumentSchema = z
  .object({
    relationshipKinds: z.array(relationshipKindSchema).default([]),
    consequenceKinds: z.array(consequenceKindSchema).default([]),
    detailSchemas: z.record(narrativeDefinitionIdSchema, detailSchemaDocumentSchema).default({}),
    threadKinds: z.array(threadKindSchema).default([])
  })
  .strict()
  .superRefine((value, ctx) => {
    addDuplicateIdIssues(value.relationshipKinds, 'relationshipKinds', ctx);
    addDuplicateIdIssues(value.consequenceKinds, 'consequenceKinds', ctx);
    addDuplicateIdIssues(value.threadKinds, 'threadKinds', ctx);

    value.consequenceKinds.forEach((definition, index) => {
      if (Object.hasOwn(value.detailSchemas, definition.detailSchema)) {
        return;
      }

      ctx.addIssue({
        code: 'custom',
        path: ['consequenceKinds', index, 'detailSchema'],
        message: `Missing detail schema "${definition.detailSchema}" for consequence kind "${definition.id}"`
      });
    });
  });

export type NarrativeRefKind = z.infer<typeof narrativeRefKindSchema>;
export type NarrativeDefinitionsDocument = z.infer<typeof narrativeDefinitionsDocumentSchema>;

/** A typed pointer at something a narrative state can name, in the active campaign. */
export type NarrativeRef =
  | { kind: 'character'; id: string }
  | { kind: 'npc'; id: string }
  | { kind: 'location'; id: string }
  | { kind: 'campaign'; id: string };
