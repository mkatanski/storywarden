import * as z from 'zod';
import { promiseTry } from '#shared/promise-try.js';
import { LINKED_RULE_KIND } from '#domains/rules/index.js';
import { defineTool, type DefinedTool } from './define-tool.js';
import {
  nonEmptyStringInputSchema,
  packScopedRefInputSchema,
  packScopedRefOutputSchema
} from './schemas.js';

const ruleHitSchema = z.object({
  packId: z.string(),
  sectionId: z.string(),
  title: z.string(),
  text: z.string()
});

const compendiumFacetSchema = z.discriminatedUnion('type', [
  z.object({
    key: z.string().min(1),
    type: z.literal('string'),
    value: z.string().min(1)
  }),
  z.object({
    key: z.string().min(1),
    type: z.literal('string[]'),
    values: z.array(z.string().min(1)).min(1)
  }),
  z.object({
    key: z.string().min(1),
    type: z.literal('number'),
    value: z.number()
  }),
  z.object({
    key: z.string().min(1),
    type: z.literal('boolean'),
    value: z.boolean()
  })
]);

const sourceAttributionSchema = z.object({
  sourceId: z.string().min(1),
  citation: z.string().min(1),
  locator: z.string().min(1).optional(),
  excerptRef: z.string().min(1).optional()
});

const relationshipEdgeSchema = z.object({
  kind: z.string().min(1),
  target: packScopedRefOutputSchema,
  qualifiers: z.array(compendiumFacetSchema)
});

/** A `linkedRules` entry: always a rules section; links to other kinds are relationships. */
const linkedRuleRefOutputSchema = z.object({
  kind: z.literal(LINKED_RULE_KIND),
  id: z.string().min(1)
});

const rulesSectionEnvelopeSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().min(1).optional(),
  text: z.string().min(1),
  sectionType: z.string().min(1).optional(),
  tags: z.array(z.string().min(1)),
  linkedRules: z.array(linkedRuleRefOutputSchema),
  relationships: z.array(relationshipEdgeSchema),
  source: z.array(sourceAttributionSchema)
});

const compendiumRecordSchema = z.object({
  kind: z.string().min(1),
  id: z.string().min(1),
  name: z.string().min(1),
  aliases: z.array(z.string()),
  summary: z.string().min(1),
  text: z.string().min(1).optional(),
  tags: z.array(z.string()),
  facets: z.array(compendiumFacetSchema),
  linkedRules: z.array(linkedRuleRefOutputSchema),
  relationships: z.array(relationshipEdgeSchema),
  source: z.array(sourceAttributionSchema),
  data: z.unknown()
});

const compendiumRelationshipSchema = z.object({
  kind: z.string().min(1),
  source: packScopedRefOutputSchema,
  target: packScopedRefOutputSchema,
  qualifiers: z.array(compendiumFacetSchema)
});

const relatedCompendiumSchema = z.object({
  relationship: compendiumRelationshipSchema,
  record: compendiumRecordSchema
});

const playBundleSchema = z.object({
  recipeId: z.string().min(1),
  focusRefs: z.array(packScopedRefOutputSchema),
  records: z.array(compendiumRecordSchema),
  rulesSections: z.array(rulesSectionEnvelopeSchema),
  relationships: z.array(compendiumRelationshipSchema)
});

export const rulesTools: readonly DefinedTool[] = [
  defineTool({
    name: 'lookup_rules',
    description: 'Look up exact local rules entries.',
    input: z.object({
      query: nonEmptyStringInputSchema
    }),
    output: z.object({
      hits: z.array(ruleHitSchema)
    }),
    handler: ({ query }, ctx) =>
      promiseTry(() => {
        const hits = ctx.rules.search(query, { packId: ctx.rulesPackId }).slice(0, 5);

        ctx.eventLog.append(ctx.sessionId, 'rules_lookup', { query });

        return { hits };
      })
  }),
  defineTool({
    name: 'get_compendium_entry',
    description: 'Look up one pack-scoped compendium entry by exact id, name, or alias.',
    input: z.object({
      kind: nonEmptyStringInputSchema,
      idOrName: nonEmptyStringInputSchema
    }),
    output: z.object({
      entry: compendiumRecordSchema.nullable()
    }),
    handler: ({ kind, idOrName }, ctx) =>
      promiseTry(() => ({
        entry: ctx.rules.getCompendiumEntry({ packId: ctx.rulesPackId, kind, idOrName })
      }))
  }),
  defineTool({
    name: 'search_compendium',
    description: 'Search pack-scoped compendium entries by text and scalar facet filters.',
    input: z.object({
      kind: nonEmptyStringInputSchema,
      query: nonEmptyStringInputSchema.optional(),
      filters: z
        .array(
          z.object({
            key: nonEmptyStringInputSchema,
            equals: z.union([nonEmptyStringInputSchema, z.number(), z.boolean()])
          })
        )
        .optional()
    }),
    output: z.object({
      records: z.array(compendiumRecordSchema)
    }),
    handler: (input, ctx) =>
      promiseTry(() => ({
        records: ctx.rules.searchCompendium({ packId: ctx.rulesPackId, ...input })
      }))
  }),
  defineTool({
    name: 'get_related_compendium',
    description: 'Traverse pack-scoped compendium relationships from a typed ref.',
    input: z.object({
      ref: packScopedRefInputSchema,
      direction: z.enum(['outbound', 'reverse']).default('outbound'),
      relationshipKinds: z.array(nonEmptyStringInputSchema).min(1).optional(),
      targetKinds: z.array(nonEmptyStringInputSchema).min(1).optional(),
      limit: z.number().int().positive().optional()
    }),
    output: z.object({
      related: z.array(relatedCompendiumSchema)
    }),
    handler: (input, ctx) =>
      promiseTry(() => ({
        related: ctx.rules.getRelated({ packId: ctx.rulesPackId, ...input })
      }))
  }),
  defineTool({
    name: 'build_play_rules_bundle',
    description: 'Assemble a bounded pack-scoped play bundle from a named recipe and focus refs.',
    input: z.object({
      recipeId: nonEmptyStringInputSchema,
      focusRefs: z.array(packScopedRefInputSchema)
    }),
    output: z.object({
      bundle: playBundleSchema.nullable()
    }),
    handler: ({ recipeId, focusRefs }, ctx) =>
      promiseTry(() => ({
        bundle: ctx.rules.buildPlayBundle({ packId: ctx.rulesPackId, recipeId, focusRefs })
      }))
  })
];
