import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { LINKED_RULE_KIND } from '../../domain/rules.types';
import { LookUpRulesCommand } from '../../application/commands/look-up-rules.command';
import { GetCompendiumEntryQuery } from '../../application/queries/get-compendium-entry.query';
import { GetCompendiumRecordsQuery } from '../../application/queries/get-compendium-records.query';
import { GetPlayBundleQuery } from '../../application/queries/get-play-bundle.query';
import { GetRelatedRecordsQuery } from '../../application/queries/get-related-records.query';
import {
  nonEmptyStringInputSchema,
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  Tool
} from '@storywarden/core/mcp';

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

const lookupRulesInput = z.object({
  query: nonEmptyStringInputSchema
});

const lookupRulesOutput = z.object({
  hits: z.array(ruleHitSchema)
});

const getCompendiumEntryInput = z.object({
  kind: nonEmptyStringInputSchema,
  idOrName: nonEmptyStringInputSchema
});

const getCompendiumEntryOutput = z.object({
  entry: compendiumRecordSchema.nullable()
});

const searchCompendiumInput = z.object({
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
});

const searchCompendiumOutput = z.object({
  records: z.array(compendiumRecordSchema)
});

const getRelatedCompendiumInput = z.object({
  ref: packScopedRefInputSchema,
  direction: z.enum(['outbound', 'reverse']).default('outbound'),
  relationshipKinds: z.array(nonEmptyStringInputSchema).min(1).optional(),
  targetKinds: z.array(nonEmptyStringInputSchema).min(1).optional(),
  limit: z.number().int().positive().optional()
});

const getRelatedCompendiumOutput = z.object({
  related: z.array(relatedCompendiumSchema)
});

const buildPlayRulesBundleInput = z.object({
  recipeId: nonEmptyStringInputSchema,
  focusRefs: z.array(packScopedRefInputSchema)
});

const buildPlayRulesBundleOutput = z.object({
  bundle: playBundleSchema.nullable()
});

/**
 * The tools for rules sections and compendium entries, each scoped to the rules pack of the
 * module the session's campaign is pinned to. A rules lookup is a command, because it logs the
 * lookup in the session's event log; the compendium tools dispatch queries. Every one is
 * read-only: the lookup's log entry records the read and changes no state, so outside a turn it
 * carries none.
 */
@Injectable()
export class RulesTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
    name: 'lookup_rules',
    description: 'Look up exact local rules entries.',
    input: lookupRulesInput,
    output: lookupRulesOutput,
    readOnly: true
  })
  async lookupRules(
    { query }: z.output<typeof lookupRulesInput>,
    session: SessionContext
  ): Promise<z.output<typeof lookupRulesOutput>> {
    return { hits: await this.commandBus.execute(new LookUpRulesCommand(session, query)) };
  }

  @Tool({
    name: 'get_compendium_entry',
    description: 'Look up one pack-scoped compendium entry by exact id, name, or alias.',
    input: getCompendiumEntryInput,
    output: getCompendiumEntryOutput,
    readOnly: true
  })
  async getCompendiumEntry(
    input: z.output<typeof getCompendiumEntryInput>,
    session: SessionContext
  ): Promise<z.output<typeof getCompendiumEntryOutput>> {
    return { entry: await this.queryBus.execute(new GetCompendiumEntryQuery(session, input)) };
  }

  @Tool({
    name: 'search_compendium',
    description: 'Search pack-scoped compendium entries by text and scalar facet filters.',
    input: searchCompendiumInput,
    output: searchCompendiumOutput,
    readOnly: true
  })
  async searchCompendium(
    input: z.output<typeof searchCompendiumInput>,
    session: SessionContext
  ): Promise<z.output<typeof searchCompendiumOutput>> {
    return { records: await this.queryBus.execute(new GetCompendiumRecordsQuery(session, input)) };
  }

  @Tool({
    name: 'get_related_compendium',
    description: 'Traverse pack-scoped compendium relationships from a typed ref.',
    input: getRelatedCompendiumInput,
    output: getRelatedCompendiumOutput,
    readOnly: true
  })
  async getRelatedCompendium(
    input: z.output<typeof getRelatedCompendiumInput>,
    session: SessionContext
  ): Promise<z.output<typeof getRelatedCompendiumOutput>> {
    return { related: await this.queryBus.execute(new GetRelatedRecordsQuery(session, input)) };
  }

  @Tool({
    name: 'build_play_rules_bundle',
    description: 'Assemble a bounded pack-scoped play bundle from a named recipe and focus refs.',
    input: buildPlayRulesBundleInput,
    output: buildPlayRulesBundleOutput,
    readOnly: true
  })
  async buildPlayRulesBundle(
    input: z.output<typeof buildPlayRulesBundleInput>,
    session: SessionContext
  ): Promise<z.output<typeof buildPlayRulesBundleOutput>> {
    return { bundle: await this.queryBus.execute(new GetPlayBundleQuery(session, input)) };
  }
}
