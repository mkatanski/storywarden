import { sql } from 'drizzle-orm';
import {
  foreignKey,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text
} from 'drizzle-orm/sqlite-core';

// The rules context's tables: the rules sections and the compendium of each module pack, rebuilt
// from the pack. Their FTS5 indexes, `rules_sections_fts` and `compendium_records_fts`, are
// virtual tables that Drizzle cannot declare; the baseline migration creates them, and queries
// reach them with raw `sql`.

export const rulesSections = sqliteTable(
  'rules_sections',
  {
    packId: text('pack_id').notNull(),
    sectionId: text('section_id').notNull(),
    title: text('title').notNull(),
    text: text('text').notNull(),
    summary: text('summary'),
    sectionType: text('section_type'),
    tagsJson: text('tags_json').notNull().default('[]'),
    linkedRulesJson: text('linked_rules_json').notNull().default('[]'),
    relationshipsJson: text('relationships_json').notNull().default('[]'),
    sourceJson: text('source_json').notNull().default('[]')
  },
  (table) => [primaryKey({ columns: [table.packId, table.sectionId] })]
);

export const compendiumRecords = sqliteTable(
  'compendium_records',
  {
    packId: text('pack_id').notNull(),
    kind: text('kind').notNull(),
    recordId: text('record_id').notNull(),
    name: text('name').notNull(),
    aliasesJson: text('aliases_json').notNull().default('[]'),
    summary: text('summary').notNull(),
    text: text('text'),
    tagsJson: text('tags_json').notNull().default('[]'),
    facetsJson: text('facets_json').notNull().default('[]'),
    linkedRulesJson: text('linked_rules_json').notNull().default('[]'),
    relationshipsJson: text('relationships_json').notNull().default('[]'),
    sourceJson: text('source_json').notNull().default('[]'),
    dataJson: text('data_json').notNull()
  },
  (table) => [
    primaryKey({ columns: [table.packId, table.kind, table.recordId] }),
    index('idx_compendium_records_name').on(table.packId, table.kind, sql`name COLLATE NOCASE`)
  ]
);

export const compendiumFacets = sqliteTable(
  'compendium_facets',
  {
    packId: text('pack_id').notNull(),
    kind: text('kind').notNull(),
    recordId: text('record_id').notNull(),
    facetKey: text('facet_key').notNull(),
    facetType: text('facet_type').notNull(),
    stringValue: text('string_value'),
    numberValue: real('number_value'),
    booleanValue: integer('boolean_value')
  },
  (table) => [
    foreignKey({
      columns: [table.packId, table.kind, table.recordId],
      foreignColumns: [compendiumRecords.packId, compendiumRecords.kind, compendiumRecords.recordId]
    }).onDelete('cascade'),
    index('idx_compendium_facets_string').on(
      table.packId,
      table.kind,
      table.facetKey,
      table.stringValue
    ),
    index('idx_compendium_facets_number').on(
      table.packId,
      table.kind,
      table.facetKey,
      table.numberValue
    ),
    index('idx_compendium_facets_boolean').on(
      table.packId,
      table.kind,
      table.facetKey,
      table.booleanValue
    )
  ]
);

export const compendiumRelationships = sqliteTable(
  'compendium_relationships',
  {
    packId: text('pack_id').notNull(),
    sourceKind: text('source_kind').notNull(),
    sourceId: text('source_id').notNull(),
    relationshipKind: text('relationship_kind').notNull(),
    targetKind: text('target_kind').notNull(),
    targetId: text('target_id').notNull(),
    qualifiersJson: text('qualifiers_json').notNull().default('[]')
  },
  (table) => [
    index('idx_compendium_relationships_source').on(
      table.packId,
      table.sourceKind,
      table.sourceId,
      table.relationshipKind
    ),
    index('idx_compendium_relationships_target').on(
      table.packId,
      table.targetKind,
      table.targetId,
      table.relationshipKind
    )
  ]
);

export const playBundleRecipes = sqliteTable(
  'play_bundle_recipes',
  {
    packId: text('pack_id').notNull(),
    recipeId: text('recipe_id').notNull(),
    seedKindsJson: text('seed_kinds_json').notNull(),
    includeDirectLinkedRules: integer('include_direct_linked_rules').notNull(),
    relationshipKindsJson: text('relationship_kinds_json').notNull(),
    allowFollowupHop: integer('allow_followup_hop').notNull(),
    maxRecords: integer('max_records').notNull(),
    maxRulesSections: integer('max_rules_sections').notNull(),
    maxRelationships: integer('max_relationships').notNull()
  },
  (table) => [primaryKey({ columns: [table.packId, table.recipeId] })]
);
