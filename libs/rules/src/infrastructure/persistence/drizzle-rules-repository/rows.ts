import { z } from 'zod';
import {
  compendiumRecords,
  compendiumRelationships,
  parseJsonColumn,
  playBundleRecipes,
  rulesSections
} from '@storywarden/core/database';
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

// Row shapes for the rules repository queries. Each one lists the fields its select names, with
// the types SQLite hands back: TEXT as string, INTEGER as number, NULL as null. JSON columns stay
// strings here and are parsed by the materializers below.

/** A `rules_sections` row selected with `RULES_SECTION_COLUMNS`. */
export const rulesSectionRow = {
  label: 'rules section',
  row: z.object({
    id: z.string(),
    title: z.string(),
    summary: z.string().nullable(),
    text: z.string(),
    sectionType: z.string().nullable(),
    tagsJson: z.string(),
    linkedRulesJson: z.string(),
    relationshipsJson: z.string(),
    sourceJson: z.string()
  })
};

export type RulesSectionRow = z.infer<typeof rulesSectionRow.row>;

export const RULES_SECTION_COLUMNS = {
  id: rulesSections.sectionId,
  title: rulesSections.title,
  summary: rulesSections.summary,
  text: rulesSections.text,
  sectionType: rulesSections.sectionType,
  tagsJson: rulesSections.tagsJson,
  linkedRulesJson: rulesSections.linkedRulesJson,
  relationshipsJson: rulesSections.relationshipsJson,
  sourceJson: rulesSections.sourceJson
};

/** One full-text hit from `rules_sections_fts`. */
export const rulesSectionHitRow = {
  label: 'rules section search hit',
  row: z.object({
    packId: z.string(),
    sectionId: z.string(),
    title: z.string(),
    text: z.string()
  })
};

/** A `compendium_records` row selected with `COMPENDIUM_RECORD_COLUMNS`. */
export const compendiumRecordRow = {
  label: 'compendium record',
  row: z.object({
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
  })
};

export type CompendiumRecordRow = z.infer<typeof compendiumRecordRow.row>;

export const COMPENDIUM_RECORD_COLUMNS = {
  kind: compendiumRecords.kind,
  id: compendiumRecords.recordId,
  name: compendiumRecords.name,
  aliasesJson: compendiumRecords.aliasesJson,
  summary: compendiumRecords.summary,
  text: compendiumRecords.text,
  tagsJson: compendiumRecords.tagsJson,
  facetsJson: compendiumRecords.facetsJson,
  linkedRulesJson: compendiumRecords.linkedRulesJson,
  relationshipsJson: compendiumRecords.relationshipsJson,
  sourceJson: compendiumRecords.sourceJson,
  dataJson: compendiumRecords.dataJson
};

/** One record id matched by a facet filter. */
export const facetMatchRow = {
  label: 'compendium facet match',
  row: z.object({
    recordId: z.string()
  })
};

/** A `compendium_relationships` row selected with `COMPENDIUM_RELATIONSHIP_COLUMNS`. */
export const compendiumRelationshipRow = {
  label: 'compendium relationship',
  row: z.object({
    relationshipKind: z.string(),
    sourceKind: z.string(),
    sourceId: z.string(),
    targetKind: z.string(),
    targetId: z.string(),
    qualifiersJson: z.string()
  })
};

export type CompendiumRelationshipRow = z.infer<typeof compendiumRelationshipRow.row>;

export const COMPENDIUM_RELATIONSHIP_COLUMNS = {
  relationshipKind: compendiumRelationships.relationshipKind,
  sourceKind: compendiumRelationships.sourceKind,
  sourceId: compendiumRelationships.sourceId,
  targetKind: compendiumRelationships.targetKind,
  targetId: compendiumRelationships.targetId,
  qualifiersJson: compendiumRelationships.qualifiersJson
};

/** A `play_bundle_recipes` row selected with `PLAY_BUNDLE_RECIPE_COLUMNS`. */
export const playBundleRecipeRow = {
  label: 'play bundle recipe',
  row: z.object({
    id: z.string(),
    seedKindsJson: z.string(),
    includeDirectLinkedRules: z.number().int(),
    relationshipKindsJson: z.string(),
    allowFollowupHop: z.number().int(),
    maxRecords: z.number().int(),
    maxRulesSections: z.number().int(),
    maxRelationships: z.number().int()
  })
};

type PlayBundleRecipeRow = z.infer<typeof playBundleRecipeRow.row>;

export const PLAY_BUNDLE_RECIPE_COLUMNS = {
  id: playBundleRecipes.recipeId,
  seedKindsJson: playBundleRecipes.seedKindsJson,
  includeDirectLinkedRules: playBundleRecipes.includeDirectLinkedRules,
  relationshipKindsJson: playBundleRecipes.relationshipKindsJson,
  allowFollowupHop: playBundleRecipes.allowFollowupHop,
  maxRecords: playBundleRecipes.maxRecords,
  maxRulesSections: playBundleRecipes.maxRulesSections,
  maxRelationships: playBundleRecipes.maxRelationships
};

// The JSON columns hold what pack indexing wrote. Linked rules, relationship edges, sources and
// facets are checked with the runtime schemas, so linked rules must be rules_section refs. List
// lengths are not, because a pack built in code rather than loaded from a module may index a
// rules section without sources.
const storedStringsSchema = z.array(z.string());
const storedLinkedRulesSchema = z.array(linkedRuleRefSchema);
const storedRelationshipsSchema = z.array(relationshipEdgeSchema);
const storedSourceSchema = z.array(sourceAttributionSchema);
const storedFacetsSchema = z.array(facetValueSchema);

export function materializeRulesSection(row: RulesSectionRow): RulesSectionRecord {
  const owner = `rules section "${row.id}"`;

  return {
    id: row.id,
    title: row.title,
    ...(row.summary ? { summary: row.summary } : {}),
    text: row.text,
    ...(row.sectionType ? { sectionType: row.sectionType } : {}),
    tags: parseJsonColumn(storedStringsSchema, row.tagsJson, { column: 'tags_json', owner }),
    linkedRules: parseJsonColumn(storedLinkedRulesSchema, row.linkedRulesJson, {
      column: 'linked_rules_json',
      owner
    }),
    relationships: parseJsonColumn(storedRelationshipsSchema, row.relationshipsJson, {
      column: 'relationships_json',
      owner
    }),
    source: parseJsonColumn(storedSourceSchema, row.sourceJson, { column: 'source_json', owner })
  };
}

export function materializeRecord(row: CompendiumRecordRow): CompendiumRecord {
  const owner = `compendium record ${row.kind}:${row.id}`;

  return {
    kind: row.kind,
    id: row.id,
    name: row.name,
    aliases: parseJsonColumn(storedStringsSchema, row.aliasesJson, {
      column: 'aliases_json',
      owner
    }),
    summary: row.summary,
    ...(row.text ? { text: row.text } : {}),
    tags: parseJsonColumn(storedStringsSchema, row.tagsJson, { column: 'tags_json', owner }),
    facets: parseJsonColumn(storedFacetsSchema, row.facetsJson, { column: 'facets_json', owner }),
    linkedRules: parseJsonColumn(storedLinkedRulesSchema, row.linkedRulesJson, {
      column: 'linked_rules_json',
      owner
    }),
    relationships: parseJsonColumn(storedRelationshipsSchema, row.relationshipsJson, {
      column: 'relationships_json',
      owner
    }),
    source: parseJsonColumn(storedSourceSchema, row.sourceJson, { column: 'source_json', owner }),
    // Record data was checked against its kind's JSON Schema when the module loaded.
    data: parseJsonColumn(z.unknown(), row.dataJson, { column: 'data_json', owner })
  };
}

export function materializeRelationship(row: CompendiumRelationshipRow): CompendiumRelationship {
  const owner = `relationship ${row.relationshipKind} from ${row.sourceKind}:${row.sourceId} to ${row.targetKind}:${row.targetId}`;

  return {
    kind: row.relationshipKind,
    source: { kind: row.sourceKind, id: row.sourceId },
    target: { kind: row.targetKind, id: row.targetId },
    qualifiers: parseJsonColumn(storedFacetsSchema, row.qualifiersJson, {
      column: 'qualifiers_json',
      owner
    })
  };
}

export function materializeRecipe(row: PlayBundleRecipeRow): PlayBundleRecipe {
  const owner = `play bundle recipe "${row.id}"`;

  return {
    id: row.id,
    seedKinds: parseJsonColumn(storedStringsSchema, row.seedKindsJson, {
      column: 'seed_kinds_json',
      owner
    }),
    includeDirectLinkedRules: Boolean(row.includeDirectLinkedRules),
    relationshipKinds: parseJsonColumn(storedStringsSchema, row.relationshipKindsJson, {
      column: 'relationship_kinds_json',
      owner
    }),
    allowFollowupHop: Boolean(row.allowFollowupHop),
    maxRecords: row.maxRecords,
    maxRulesSections: row.maxRulesSections,
    maxRelationships: row.maxRelationships
  };
}
