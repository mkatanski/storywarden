import type { GameDb } from '../../db/database.js';
import type { RulesPack } from '../rules-pack.js';

type PackCompendium = NonNullable<RulesPack['compendium']>;
type PackCompendiumRecord = NonNullable<PackCompendium['records']>[number];

export type PackIndexingStatements = ReturnType<typeof preparePackIndexingStatements>;

export function preparePackIndexingStatements(db: GameDb) {
  const insertSection = db.prepare(
    `INSERT OR REPLACE INTO rules_sections
      (pack_id, section_id, title, summary, text, section_type, tags_json, linked_rules_json, relationships_json, source_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertFts = db.prepare(
    'INSERT INTO rules_sections_fts (pack_id, section_id, title, summary, text) VALUES (?, ?, ?, ?, ?)'
  );
  const clearSections = db.prepare('DELETE FROM rules_sections WHERE pack_id = ?');
  const clearFts = db.prepare('DELETE FROM rules_sections_fts WHERE pack_id = ?');
  const insertCompendiumRecord = db.prepare(
    `INSERT OR REPLACE INTO compendium_records
      (pack_id, kind, record_id, name, aliases_json, summary, text, tags_json, facets_json, linked_rules_json, relationships_json, source_json, data_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertCompendiumFacet = db.prepare(
    `INSERT INTO compendium_facets
      (pack_id, kind, record_id, facet_key, facet_type, string_value, number_value, boolean_value)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertCompendiumRelationship = db.prepare(
    `INSERT INTO compendium_relationships
      (pack_id, source_kind, source_id, relationship_kind, target_kind, target_id, qualifiers_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertCompendiumFts = db.prepare(
    `INSERT INTO compendium_records_fts (pack_id, kind, record_id, name, aliases, summary, text)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertPlayBundleRecipe = db.prepare(
    `INSERT OR REPLACE INTO play_bundle_recipes
      (pack_id, recipe_id, seed_kinds_json, include_direct_linked_rules, relationship_kinds_json, allow_followup_hop, max_records, max_rules_sections, max_relationships)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const clearCompendiumRecords = db.prepare('DELETE FROM compendium_records WHERE pack_id = ?');
  const clearCompendiumFacets = db.prepare('DELETE FROM compendium_facets WHERE pack_id = ?');
  const clearCompendiumRelationships = db.prepare(
    'DELETE FROM compendium_relationships WHERE pack_id = ?'
  );
  const clearCompendiumFts = db.prepare('DELETE FROM compendium_records_fts WHERE pack_id = ?');
  const clearPlayBundleRecipes = db.prepare('DELETE FROM play_bundle_recipes WHERE pack_id = ?');

  return {
    insertSection,
    insertFts,
    clearSections,
    clearFts,
    insertCompendiumRecord,
    insertCompendiumFacet,
    insertCompendiumRelationship,
    insertCompendiumFts,
    insertPlayBundleRecipe,
    clearCompendiumRecords,
    clearCompendiumFacets,
    clearCompendiumRelationships,
    clearCompendiumFts,
    clearPlayBundleRecipes
  };
}

/**
 * Replaces everything indexed for `pack.id` with the pack's sections, compendium records and
 * play bundle recipes. The caller runs it inside one transaction.
 */
export function indexRulesPack(statements: PackIndexingStatements, pack: RulesPack): void {
  clearIndexedPack(statements, pack.id);
  indexRulesSections(statements, pack);
  indexCompendiumRecords(statements, pack);
  indexPlayBundleRecipes(statements, pack);
}

function clearIndexedPack(statements: PackIndexingStatements, packId: string): void {
  statements.clearSections.run(packId);
  statements.clearFts.run(packId);
  statements.clearCompendiumRecords.run(packId);
  statements.clearCompendiumFacets.run(packId);
  statements.clearCompendiumRelationships.run(packId);
  statements.clearCompendiumFts.run(packId);
  statements.clearPlayBundleRecipes.run(packId);
}

function indexRulesSections(statements: PackIndexingStatements, pack: RulesPack): void {
  const seenSectionIds = new Set<string>();

  for (const section of pack.sections) {
    if (seenSectionIds.has(section.id)) {
      throw new Error(`Duplicate rules section id: ${section.id}`);
    }

    seenSectionIds.add(section.id);
    statements.insertSection.run(
      pack.id,
      section.id,
      section.title,
      section.summary ?? null,
      section.text,
      section.sectionType ?? null,
      JSON.stringify(section.tags ?? []),
      JSON.stringify(section.linkedRules ?? []),
      JSON.stringify(section.relationships ?? []),
      JSON.stringify(section.source)
    );
    statements.insertFts.run(
      pack.id,
      section.id,
      section.title,
      section.summary ?? '',
      section.text
    );
  }
}

function indexCompendiumRecords(statements: PackIndexingStatements, pack: RulesPack): void {
  const seenCompendiumRecordIds = new Set<string>();

  for (const record of pack.compendium?.records ?? []) {
    const recordRef = `${record.kind}:${record.id}`;

    if (seenCompendiumRecordIds.has(recordRef)) {
      throw new Error(`Duplicate compendium record id: ${recordRef}`);
    }

    seenCompendiumRecordIds.add(recordRef);
    statements.insertCompendiumRecord.run(
      pack.id,
      record.kind,
      record.id,
      record.name,
      JSON.stringify(record.aliases ?? []),
      record.summary,
      record.text ?? null,
      JSON.stringify(record.tags ?? []),
      JSON.stringify(record.facets ?? []),
      JSON.stringify(record.linkedRules ?? []),
      JSON.stringify(record.relationships ?? []),
      JSON.stringify(record.source),
      JSON.stringify(record.data)
    );
    statements.insertCompendiumFts.run(
      pack.id,
      record.kind,
      record.id,
      record.name,
      (record.aliases ?? []).join(' '),
      record.summary,
      record.text ?? ''
    );

    indexRecordFacets(statements, pack.id, record);

    for (const relationship of record.relationships ?? []) {
      statements.insertCompendiumRelationship.run(
        pack.id,
        record.kind,
        record.id,
        relationship.kind,
        relationship.target.kind,
        relationship.target.id,
        JSON.stringify(relationship.qualifiers ?? [])
      );
    }
  }
}

function indexRecordFacets(
  statements: PackIndexingStatements,
  packId: string,
  record: PackCompendiumRecord
): void {
  for (const facet of record.facets ?? []) {
    switch (facet.type) {
      case 'string':
        statements.insertCompendiumFacet.run(
          packId,
          record.kind,
          record.id,
          facet.key,
          facet.type,
          facet.value,
          null,
          null
        );
        break;
      case 'string[]':
        for (const value of facet.values) {
          statements.insertCompendiumFacet.run(
            packId,
            record.kind,
            record.id,
            facet.key,
            facet.type,
            value,
            null,
            null
          );
        }
        break;
      case 'number':
        statements.insertCompendiumFacet.run(
          packId,
          record.kind,
          record.id,
          facet.key,
          facet.type,
          null,
          facet.value,
          null
        );
        break;
      case 'boolean':
        statements.insertCompendiumFacet.run(
          packId,
          record.kind,
          record.id,
          facet.key,
          facet.type,
          null,
          null,
          facet.value ? 1 : 0
        );
        break;
    }
  }
}

function indexPlayBundleRecipes(statements: PackIndexingStatements, pack: RulesPack): void {
  const seenRecipeIds = new Set<string>();

  for (const recipe of pack.compendium?.recipes ?? []) {
    if (seenRecipeIds.has(recipe.id)) {
      throw new Error(`Duplicate play bundle recipe id: ${recipe.id}`);
    }

    seenRecipeIds.add(recipe.id);
    statements.insertPlayBundleRecipe.run(
      pack.id,
      recipe.id,
      JSON.stringify(recipe.seedKinds),
      recipe.includeDirectLinkedRules ? 1 : 0,
      JSON.stringify(recipe.relationshipKinds ?? []),
      recipe.allowFollowupHop ? 1 : 0,
      recipe.maxRecords,
      recipe.maxRulesSections,
      recipe.maxRelationships
    );
  }
}
