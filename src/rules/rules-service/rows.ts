import { z } from 'zod';
import { toErrorMessage } from '../../core/error-message.js';
import { packScopedRefSchema } from '../../capabilities/types.js';
import { facetValueSchema, relationshipEdgeSchema, sourceAttributionSchema } from '../types.js';
import type {
  CompendiumRecord,
  CompendiumRelationship,
  PlayBundleRecipe,
  RulesSectionRecord
} from './types.js';

export type RulesSectionRow = {
  id: string;
  title: string;
  summary: string | null;
  text: string;
  sectionType: string | null;
  tagsJson: string;
  linkedRulesJson: string;
  relationshipsJson: string;
  sourceJson: string;
};

export type CompendiumRecordRow = {
  kind: string;
  id: string;
  name: string;
  aliasesJson: string;
  summary: string;
  text: string | null;
  tagsJson: string;
  facetsJson: string;
  linkedRulesJson: string;
  relationshipsJson: string;
  sourceJson: string;
  dataJson: string;
};

export type CompendiumRelationshipRow = {
  relationshipKind: string;
  sourceKind: string;
  sourceId: string;
  targetKind: string;
  targetId: string;
  qualifiersJson: string;
};

export type PlayBundleRecipeRow = {
  id: string;
  seedKindsJson: string;
  includeDirectLinkedRules: number;
  relationshipKindsJson: string;
  allowFollowupHop: number;
  maxRecords: number;
  maxRulesSections: number;
  maxRelationships: number;
};

// The JSON columns hold what pack indexing wrote. Refs, relationship edges, sources and facets
// are checked with the schemas the authoring data was parsed with. List lengths are not, because
// a pack built in code rather than loaded from a module may index an entry without sources.
const storedStringsSchema = z.array(z.string());
const storedRefsSchema = z.array(packScopedRefSchema);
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
    linkedRules: parseStoredJson(storedRefsSchema, row.linkedRulesJson, 'linked_rules_json', owner),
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
    linkedRules: parseStoredJson(storedRefsSchema, row.linkedRulesJson, 'linked_rules_json', owner),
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
