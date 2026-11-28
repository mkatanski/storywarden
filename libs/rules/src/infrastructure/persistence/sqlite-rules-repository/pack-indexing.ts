import type { GameDb, RunResult } from '@storywarden/core/database';
import type { ParsedRulesPack } from '../../../application/rules-pack';

type PackCompendiumRecord = ParsedRulesPack['compendium']['records'][number];

/** A prepared write statement; pack indexing only runs its statements. */
type WriteStatement = { run(...params: unknown[]): RunResult };

/**
 * Writes a parsed rules pack into the rules tables: its sections, compendium records with their
 * facets and relationships, the full-text tables, and its play bundle recipes.
 */
export class PackIndexer {
  private readonly insertSection: WriteStatement;
  private readonly insertFts: WriteStatement;
  private readonly clearSections: WriteStatement;
  private readonly clearFts: WriteStatement;
  private readonly insertCompendiumRecord: WriteStatement;
  private readonly insertCompendiumFacet: WriteStatement;
  private readonly insertCompendiumRelationship: WriteStatement;
  private readonly insertCompendiumFts: WriteStatement;
  private readonly insertPlayBundleRecipe: WriteStatement;
  private readonly clearCompendiumRecords: WriteStatement;
  private readonly clearCompendiumFacets: WriteStatement;
  private readonly clearCompendiumRelationships: WriteStatement;
  private readonly clearCompendiumFts: WriteStatement;
  private readonly clearPlayBundleRecipes: WriteStatement;

  constructor(db: GameDb) {
    this.insertSection = db.prepare(
      `INSERT OR REPLACE INTO rules_sections
        (pack_id, section_id, title, summary, text, section_type, tags_json, linked_rules_json, relationships_json, source_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    this.insertFts = db.prepare(
      'INSERT INTO rules_sections_fts (pack_id, section_id, title, summary, text) VALUES (?, ?, ?, ?, ?)'
    );
    this.clearSections = db.prepare('DELETE FROM rules_sections WHERE pack_id = ?');
    this.clearFts = db.prepare('DELETE FROM rules_sections_fts WHERE pack_id = ?');
    this.insertCompendiumRecord = db.prepare(
      `INSERT OR REPLACE INTO compendium_records
        (pack_id, kind, record_id, name, aliases_json, summary, text, tags_json, facets_json, linked_rules_json, relationships_json, source_json, data_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    this.insertCompendiumFacet = db.prepare(
      `INSERT INTO compendium_facets
        (pack_id, kind, record_id, facet_key, facet_type, string_value, number_value, boolean_value)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    this.insertCompendiumRelationship = db.prepare(
      `INSERT INTO compendium_relationships
        (pack_id, source_kind, source_id, relationship_kind, target_kind, target_id, qualifiers_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    this.insertCompendiumFts = db.prepare(
      `INSERT INTO compendium_records_fts (pack_id, kind, record_id, name, aliases, summary, text)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    this.insertPlayBundleRecipe = db.prepare(
      `INSERT OR REPLACE INTO play_bundle_recipes
        (pack_id, recipe_id, seed_kinds_json, include_direct_linked_rules, relationship_kinds_json, allow_followup_hop, max_records, max_rules_sections, max_relationships)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    this.clearCompendiumRecords = db.prepare('DELETE FROM compendium_records WHERE pack_id = ?');
    this.clearCompendiumFacets = db.prepare('DELETE FROM compendium_facets WHERE pack_id = ?');
    this.clearCompendiumRelationships = db.prepare(
      'DELETE FROM compendium_relationships WHERE pack_id = ?'
    );
    this.clearCompendiumFts = db.prepare('DELETE FROM compendium_records_fts WHERE pack_id = ?');
    this.clearPlayBundleRecipes = db.prepare('DELETE FROM play_bundle_recipes WHERE pack_id = ?');
  }

  /**
   * Replaces everything indexed for `pack.id` with the pack's sections, compendium records and
   * play bundle recipes. The caller parses the pack first and runs this inside one transaction.
   */
  index(pack: ParsedRulesPack): void {
    this.clearIndexedPack(pack.id);
    this.indexRulesSections(pack);
    this.indexCompendiumRecords(pack);
    this.indexPlayBundleRecipes(pack);
  }

  private clearIndexedPack(packId: string): void {
    this.clearSections.run(packId);
    this.clearFts.run(packId);
    this.clearCompendiumRecords.run(packId);
    this.clearCompendiumFacets.run(packId);
    this.clearCompendiumRelationships.run(packId);
    this.clearCompendiumFts.run(packId);
    this.clearPlayBundleRecipes.run(packId);
  }

  private indexRulesSections(pack: ParsedRulesPack): void {
    const seenSectionIds = new Set<string>();

    for (const section of pack.sections) {
      if (seenSectionIds.has(section.id)) {
        throw new Error(`Duplicate rules section id: ${section.id}`);
      }

      seenSectionIds.add(section.id);
      this.insertSection.run(
        pack.id,
        section.id,
        section.title,
        section.summary ?? null,
        section.text,
        section.sectionType ?? null,
        JSON.stringify(section.tags ?? []),
        JSON.stringify(section.linkedRules),
        JSON.stringify(section.relationships ?? []),
        JSON.stringify(section.source)
      );
      this.insertFts.run(pack.id, section.id, section.title, section.summary ?? '', section.text);
    }
  }

  private indexCompendiumRecords(pack: ParsedRulesPack): void {
    const seenCompendiumRecordIds = new Set<string>();

    for (const record of pack.compendium.records) {
      const recordRef = `${record.kind}:${record.id}`;

      if (seenCompendiumRecordIds.has(recordRef)) {
        throw new Error(`Duplicate compendium record id: ${recordRef}`);
      }

      seenCompendiumRecordIds.add(recordRef);
      this.insertCompendiumRecord.run(
        pack.id,
        record.kind,
        record.id,
        record.name,
        JSON.stringify(record.aliases),
        record.summary,
        record.text ?? null,
        JSON.stringify(record.tags),
        JSON.stringify(record.facets),
        JSON.stringify(record.linkedRules),
        JSON.stringify(record.relationships),
        JSON.stringify(record.source),
        JSON.stringify(record.data)
      );
      this.insertCompendiumFts.run(
        pack.id,
        record.kind,
        record.id,
        record.name,
        record.aliases.join(' '),
        record.summary,
        record.text ?? ''
      );

      this.indexRecordFacets(pack.id, record);

      for (const relationship of record.relationships) {
        this.insertCompendiumRelationship.run(
          pack.id,
          record.kind,
          record.id,
          relationship.kind,
          relationship.target.kind,
          relationship.target.id,
          JSON.stringify(relationship.qualifiers)
        );
      }
    }
  }

  private indexRecordFacets(packId: string, record: PackCompendiumRecord): void {
    for (const facet of record.facets) {
      switch (facet.type) {
        case 'string':
          this.insertCompendiumFacet.run(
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
            this.insertCompendiumFacet.run(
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
          this.insertCompendiumFacet.run(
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
          this.insertCompendiumFacet.run(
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

  private indexPlayBundleRecipes(pack: ParsedRulesPack): void {
    const seenRecipeIds = new Set<string>();

    for (const recipe of pack.compendium.recipes) {
      if (seenRecipeIds.has(recipe.id)) {
        throw new Error(`Duplicate play bundle recipe id: ${recipe.id}`);
      }

      seenRecipeIds.add(recipe.id);
      this.insertPlayBundleRecipe.run(
        pack.id,
        recipe.id,
        JSON.stringify(recipe.seedKinds),
        recipe.includeDirectLinkedRules ? 1 : 0,
        JSON.stringify(recipe.relationshipKinds),
        recipe.allowFollowupHop ? 1 : 0,
        recipe.maxRecords,
        recipe.maxRulesSections,
        recipe.maxRelationships
      );
    }
  }
}
