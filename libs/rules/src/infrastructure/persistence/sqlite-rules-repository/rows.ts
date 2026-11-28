import { z } from 'zod';
import { toErrorMessage } from '@storywarden/shared/util';
import {
  facetValueSchema,
  linkedRuleRefSchema,
  relationshipEdgeSchema,
  sourceAttributionSchema
} from '../../../domain/rules.types';
import type {
  CompendiumRecord,
  CompendiumRelationship,
  PlayBundleRecipe,
  RulesSectionRecord
} from '../../../domain/rules-lookup.types';

// Row schemas for the rules repository queries. Each one lists the columns its SELECT aliases, with
// the types SQLite hands back: TEXT as string, INTEGER as number, NULL as null. JSON columns stay
// strings here and are parsed by the materializers below.
export const rulesSectionRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string().nullable(),
  text: z.string(),
  sectionType: z.string().nullable(),
  tagsJson: z.string(),
  linkedRulesJson: z.string(),
  relationshipsJson: z.string(),
  sourceJson: z.string()
});

export type RulesSectionRow = z.infer<typeof rulesSectionRowSchema>;

/** One full-text hit from `rules_sections_fts`. */
export const rulesSectionHitRowSchema = z.object({
  packId: z.string(),
  sectionId: z.string(),
  title: z.string(),
  text: z.string()
});

export const compendiumRecordRowSchema = z.object({
  kind: z.string(),
  id: z.string(),
  name: z.string(),
  aliasesJson: z.string(),
  summary: z.string(),
  text: z.string().nullable(),
  tagsJson: z.string(),
  facetsJson: z.string(),
  linkedRulesJson: z.string(),
  relationshipsJson: z.string(),
  sourceJson: z.string(),
  dataJson: z.string()
});

export type CompendiumRecordRow = z.infer<typeof compendiumRecordRowSchema>;

/** One record id matched by a facet filter. */
export const facetMatchRowSchema = z.object({
  recordId: z.string()
});

export type FacetMatchRow = z.infer<typeof facetMatchRowSchema>;

export const compendiumRelationshipRowSchema = z.object({
  relationshipKind: z.string(),
  sourceKind: z.string(),
  sourceId: z.string(),
  targetKind: z.string(),
  targetId: z.string(),
  qualifiersJson: z.string()
});

export type CompendiumRelationshipRow = z.infer<typeof compendiumRelationshipRowSchema>;

export const playBundleRecipeRowSchema = z.object({
  id: z.string(),
  seedKindsJson: z.string(),
  includeDirectLinkedRules: z.number().int(),
  relationshipKindsJson: z.string(),
  allowFollowupHop: z.number().int(),
  maxRecords: z.number().int(),
  maxRulesSections: z.number().int(),
  maxRelationships: z.number().int()
});

export type PlayBundleRecipeRow = z.infer<typeof playBundleRecipeRowSchema>;

// The JSON columns hold what pack indexing wrote. Linked rules, relationship edges, sources and
// facets are checked with the runtime schemas, so linked rules must be rules_section refs. List
// lengths are not, because a pack built in code rather than loaded from a module may index a
// rules section without sources.
const storedStringsSchema = z.array(z.string());
const storedLinkedRulesSchema = z.array(linkedRuleRefSchema);
const storedRelationshipsSchema = z.array(relationshipEdgeSchema);
const storedSourceSchema = z.array(sourceAttributionSchema);
const storedFacetsSchema = z.array(facetValueSchema);

/** Parses one JSON column read from the database and validates it against `schema`. */
function parseStoredJson<T>(schema: z.ZodType<T>, json: string, column: string, owner: string): T {
  let value: unknown;

  try {
    value = JSON.parse(json);
  } catch (error) {
    throw new Error(`Invalid ${column} stored for ${owner}: ${toErrorMessage(error)}`, {
      cause: error
    });
  }

  const result = schema.safeParse(value);

  if (!result.success) {
    throw new Error(`Invalid ${column} stored for ${owner}: ${z.prettifyError(result.error)}`, {
      cause: result.error
    });
  }

  return result.data;
}

export function materializeRulesSection(row: RulesSectionRow): RulesSectionRecord {
  const owner = `rules section "${row.id}"`;

  return {
    id: row.id,
    title: row.title,
    ...(row.summary ? { summary: row.summary } : {}),
    text: row.text,
    ...(row.sectionType ? { sectionType: row.sectionType } : {}),
    tags: parseStoredJson(storedStringsSchema, row.tagsJson, 'tags_json', owner),
    linkedRules: parseStoredJson(
      storedLinkedRulesSchema,
      row.linkedRulesJson,
      'linked_rules_json',
      owner
    ),
    relationships: parseStoredJson(
      storedRelationshipsSchema,
      row.relationshipsJson,
      'relationships_json',
      owner
    ),
    source: parseStoredJson(storedSourceSchema, row.sourceJson, 'source_json', owner)
  };
}

export function materializeRecord(row: CompendiumRecordRow): CompendiumRecord {
  const owner = `compendium record ${row.kind}:${row.id}`;

  return {
    kind: row.kind,
    id: row.id,
    name: row.name,
    aliases: parseStoredJson(storedStringsSchema, row.aliasesJson, 'aliases_json', owner),
    summary: row.summary,
    ...(row.text ? { text: row.text } : {}),
    tags: parseStoredJson(storedStringsSchema, row.tagsJson, 'tags_json', owner),
    facets: parseStoredJson(storedFacetsSchema, row.facetsJson, 'facets_json', owner),
    linkedRules: parseStoredJson(
      storedLinkedRulesSchema,
      row.linkedRulesJson,
      'linked_rules_json',
      owner
    ),
    relationships: parseStoredJson(
      storedRelationshipsSchema,
      row.relationshipsJson,
      'relationships_json',
      owner
    ),
    source: parseStoredJson(storedSourceSchema, row.sourceJson, 'source_json', owner),
    // Record data was checked against its kind's JSON Schema when the module loaded.
    data: parseStoredJson(z.unknown(), row.dataJson, 'data_json', owner)
  };
}

export function materializeRelationship(row: CompendiumRelationshipRow): CompendiumRelationship {
  const owner = `relationship ${row.relationshipKind} from ${row.sourceKind}:${row.sourceId} to ${row.targetKind}:${row.targetId}`;

  return {
    kind: row.relationshipKind,
    source: { kind: row.sourceKind, id: row.sourceId },
    target: { kind: row.targetKind, id: row.targetId },
    qualifiers: parseStoredJson(storedFacetsSchema, row.qualifiersJson, 'qualifiers_json', owner)
  };
}

export function materializeRecipe(row: PlayBundleRecipeRow): PlayBundleRecipe {
  const owner = `play bundle recipe "${row.id}"`;

  return {
    id: row.id,
    seedKinds: parseStoredJson(storedStringsSchema, row.seedKindsJson, 'seed_kinds_json', owner),
    includeDirectLinkedRules: Boolean(row.includeDirectLinkedRules),
    relationshipKinds: parseStoredJson(
      storedStringsSchema,
      row.relationshipKindsJson,
      'relationship_kinds_json',
      owner
    ),
    allowFollowupHop: Boolean(row.allowFollowupHop),
    maxRecords: row.maxRecords,
    maxRulesSections: row.maxRulesSections,
    maxRelationships: row.maxRelationships
  };
}
