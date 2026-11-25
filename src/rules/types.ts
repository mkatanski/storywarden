import { z } from 'zod';
import { packScopedRefSchema } from '../capabilities/types.js';

const definitionIdSchema = z.string().trim().min(1);
const filePathSchema = z.string().trim().min(1);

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
  z
    .object({ key: definitionIdSchema, type: z.literal('number'), value: z.number().finite() })
    .strict(),
  z.object({ key: definitionIdSchema, type: z.literal('boolean'), value: z.boolean() }).strict()
]);

export const relationshipEdgeSchema = z
  .object({
    kind: definitionIdSchema,
    target: packScopedRefSchema,
    qualifiers: z.array(facetValueSchema).default([])
  })
  .strict();

export const rulesSectionSchema = z
  .object({
    id: definitionIdSchema,
    title: z.string().trim().min(1),
    summary: z.string().trim().min(1).optional(),
    text: z.string().trim().min(1),
    sectionType: definitionIdSchema.optional(),
    tags: z.array(definitionIdSchema).default([]),
    linkedRules: z.array(packScopedRefSchema).default([]),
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
    linkedRules: z.array(packScopedRefSchema).default([]),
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

export const compendiumRecordsDocumentSchema = z
  .object({
    records: z.array(compendiumRecordSchema).default([])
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
