import { z } from 'zod';
const definitionIdSchema = z.string().trim().min(1);
const filePathSchema = z.string().trim().min(1);

export const packScopedRefSchema = z
  .object({
    kind: definitionIdSchema,
    id: definitionIdSchema
  })
  .strict();

export type PackScopedRef = z.infer<typeof packScopedRefSchema>;

export const sourceAttributionSchema = z
  .object({
    sourceId: definitionIdSchema,
    citation: z.string().trim().min(1),
    locator: z.string().trim().min(1).optional(),
    excerptRef: z.string().trim().min(1).optional()
  })
  .strict();

export const facetValueSchema = z.discriminatedUnion('type', [
  z
    .object({ key: definitionIdSchema, type: z.literal('string'), value: z.string().trim().min(1) })
    .strict(),
  z
    .object({
      key: definitionIdSchema,
      type: z.literal('string[]'),
      values: z.array(z.string().trim().min(1)).min(1)
    })
    .strict(),
  z.object({ key: definitionIdSchema, type: z.literal('number'), value: z.number() }).strict(),
  z.object({ key: definitionIdSchema, type: z.literal('boolean'), value: z.boolean() }).strict()
]);

export const relationshipEdgeSchema = z
  .object({
    kind: definitionIdSchema,
    target: packScopedRefSchema,
    qualifiers: z.array(facetValueSchema).default([])
  })
  .strict();

/**
 * The only ref kind a `linkedRules` list may hold. Links to any other kind go through
 * `relationships`.
 */
export const LINKED_RULE_KIND = 'rules_section';

/** One `linkedRules` entry: a rules section in the same pack. */
export const linkedRuleRefSchema = z
  .object({
    kind: z.literal(LINKED_RULE_KIND, {
      error: (issue) =>
        typeof issue.input === 'string'
          ? `linkedRules may only hold ${LINKED_RULE_KIND} refs, not "${issue.input}"; link other kinds through relationships`
          : undefined
    }),
    id: definitionIdSchema
  })
  .strict();

export type LinkedRuleRef = z.infer<typeof linkedRuleRefSchema>;

export const rulesSectionSchema = z
  .object({
    id: definitionIdSchema,
    title: z.string().trim().min(1),
    summary: z.string().trim().min(1).optional(),
    text: z.string().trim().min(1),
    sectionType: definitionIdSchema.optional(),
    tags: z.array(definitionIdSchema).default([]),
    linkedRules: z.array(linkedRuleRefSchema).default([]),
    relationships: z.array(relationshipEdgeSchema).default([]),
    source: z.array(sourceAttributionSchema).min(1)
  })
  .strict();

export const compendiumRecordSchema = z
  .object({
    kind: definitionIdSchema,
    id: definitionIdSchema,
    name: z.string().trim().min(1),
    aliases: z.array(z.string().trim().min(1)).default([]),
    summary: z.string().trim().min(1),
    text: z.string().trim().min(1).optional(),
    tags: z.array(definitionIdSchema).default([]),
    facets: z.array(facetValueSchema).default([]),
    linkedRules: z.array(linkedRuleRefSchema).default([]),
    relationships: z.array(relationshipEdgeSchema).default([]),
    source: z.array(sourceAttributionSchema).min(1),
    data: z.unknown()
  })
  .strict();

export const compendiumKindDefinitionSchema = z
  .object({
    id: definitionIdSchema,
    dataSchema: filePathSchema,
    filterableFacetKeys: z.array(definitionIdSchema).default([]),
    relationshipKinds: z.array(definitionIdSchema).default([])
  })
  .strict();

export const relationshipKindDefinitionSchema = z
  .object({
    id: definitionIdSchema,
    sourceKinds: z.array(definitionIdSchema).min(1),
    targetKinds: z.array(definitionIdSchema).min(1),
    qualifierKeys: z
      .array(
        z
          .object({
            key: definitionIdSchema,
            type: z.enum(['string', 'string[]', 'number', 'boolean'])
          })
          .strict()
      )
      .default([])
  })
  .strict();

export const compendiumDefinitionsDocumentSchema = z
  .object({
    kinds: z.array(compendiumKindDefinitionSchema).min(1),
    relationshipKinds: z.array(relationshipKindDefinitionSchema).default([])
  })
  .strict();

export const sourceCatalogDocumentSchema = z
  .object({
    sources: z
      .array(
        z
          .object({
            id: definitionIdSchema,
            title: z.string().trim().min(1),
            locator: z.string().trim().min(1).optional()
          })
          .strict()
      )
      .default([])
  })
  .strict();

/**
 * `linkedRules` as a module author writes it: any pack-scoped ref. Module files are parsed with
 * the authored schemas below, so module validation can report a ref of another kind with its own
 * diagnostic, at the entry's path, instead of a schema error that drops the whole file. A module
 * that passes validation is parsed again with the runtime schemas above.
 */
const authoredLinkedRulesSchema = z.array(packScopedRefSchema).default([]);

/** A rules section as a module's rule file declares it, before module validation. */
export const authoredRulesSectionSchema = rulesSectionSchema.extend({
  linkedRules: authoredLinkedRulesSchema
});

/** A compendium record as a module's record file declares it, before module validation. */
export const authoredCompendiumRecordSchema = compendiumRecordSchema.extend({
  linkedRules: authoredLinkedRulesSchema
});

export const compendiumRecordsDocumentSchema = z
  .object({
    records: z.array(authoredCompendiumRecordSchema).default([])
  })
  .strict();

export const playBundleRecipeSchema = z
  .object({
    id: definitionIdSchema,
    seedKinds: z.array(definitionIdSchema).min(1),
    includeDirectLinkedRules: z.boolean().default(true),
    relationshipKinds: z.array(definitionIdSchema).default([]),
    allowFollowupHop: z.boolean().default(false),
    maxRecords: z.number().int().min(1),
    maxRulesSections: z.number().int().min(1),
    maxRelationships: z.number().int().min(1)
  })
  .strict();

export const playBundleRecipeDocumentSchema = z
  .object({
    recipes: z.array(playBundleRecipeSchema).default([])
  })
  .strict();
