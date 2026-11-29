import { eq, sql, type SQL } from 'drizzle-orm';
import {
  compendiumFacets,
  compendiumRecords,
  compendiumRelationships,
  playBundleRecipes,
  rulesSections,
  runStatement,
  type DrizzleDb
} from '@storywarden/core/database';
import type { ParsedRulesPack } from '../../../application/rules-pack';

type PackCompendiumRecord = ParsedRulesPack['compendium']['records'][number];

type PackFacet = PackCompendiumRecord['facets'][number];

/** The value columns of one `compendium_facets` row; the facet's type decides which one is set. */
type FacetValueColumns = {
  stringValue: string | null;
  numberValue: number | null;
  booleanValue: number | null;
};

/** One row per value: a `string[]` facet stores each of its values, a boolean is stored as 0 or 1. */
function facetValueRows(facet: PackFacet): FacetValueColumns[] {
  switch (facet.type) {
    case 'string':
      return [{ stringValue: facet.value, numberValue: null, booleanValue: null }];
    case 'string[]':
      return facet.values.map((value) => ({
        stringValue: value,
        numberValue: null,
        booleanValue: null
      }));
    case 'number':
      return [{ stringValue: null, numberValue: facet.value, booleanValue: null }];
    case 'boolean':
      return [{ stringValue: null, numberValue: null, booleanValue: facet.value ? 1 : 0 }];
  }
}

/**
 * The `VALUES` clause of a raw insert, each value a bound parameter. `undefined` is bound as NULL,
 * which `INSERT OR REPLACE` turns into the column's default, so a section built in code without
 * `source` (`JSON.stringify(undefined)` is `undefined`) stores `[]`. It is mapped here because
 * node:sqlite refuses to bind `undefined` in Node 24, and a bare `${undefined}` in a `sql` template
 * would leave a gap in the statement instead.
 */
function valuesOf(values: unknown[]): SQL {
  return sql`VALUES (${sql.join(
    values.map((value) => sql.param(value ?? null)),
    sql`, `
  )})`;
}

/**
 * Writes a parsed rules pack into the rules tables: its sections, compendium records with their
 * facets and relationships, the full-text tables, and its play bundle recipes.
 *
 * Sections, records and recipes are written with `INSERT OR REPLACE`, which the insert builder
 * cannot express, and the FTS5 tables have no Drizzle table, so those statements are raw `sql`.
 */
export class PackIndexer {
  constructor(private readonly db: DrizzleDb) {}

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

  /** Runs one whole statement written in raw `sql`. */
  private runRawStatement(statement: SQL): void {
    runStatement({ run: () => this.db.run(statement) });
  }

  private clearIndexedPack(packId: string): void {
    runStatement(this.db.delete(rulesSections).where(eq(rulesSections.packId, packId)));
    this.runRawStatement(sql`DELETE FROM rules_sections_fts WHERE pack_id = ${packId}`);
    runStatement(this.db.delete(compendiumRecords).where(eq(compendiumRecords.packId, packId)));
    runStatement(this.db.delete(compendiumFacets).where(eq(compendiumFacets.packId, packId)));
    runStatement(
      this.db.delete(compendiumRelationships).where(eq(compendiumRelationships.packId, packId))
    );
    this.runRawStatement(sql`DELETE FROM compendium_records_fts WHERE pack_id = ${packId}`);
    runStatement(this.db.delete(playBundleRecipes).where(eq(playBundleRecipes.packId, packId)));
  }

  private indexRulesSections(pack: ParsedRulesPack): void {
    const seenSectionIds = new Set<string>();

    for (const section of pack.sections) {
      if (seenSectionIds.has(section.id)) {
        throw new Error(`Duplicate rules section id: ${section.id}`);
      }

      seenSectionIds.add(section.id);
      this.runRawStatement(sql`
        INSERT OR REPLACE INTO rules_sections
          (pack_id, section_id, title, summary, text, section_type, tags_json, linked_rules_json, relationships_json, source_json)
        ${valuesOf([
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
        ])}`);
      this.runRawStatement(sql`
        INSERT INTO rules_sections_fts (pack_id, section_id, title, summary, text)
        ${valuesOf([pack.id, section.id, section.title, section.summary ?? '', section.text])}`);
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
      this.runRawStatement(sql`
        INSERT OR REPLACE INTO compendium_records
          (pack_id, kind, record_id, name, aliases_json, summary, text, tags_json, facets_json, linked_rules_json, relationships_json, source_json, data_json)
        ${valuesOf([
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
        ])}`);
      this.runRawStatement(sql`
        INSERT INTO compendium_records_fts (pack_id, kind, record_id, name, aliases, summary, text)
        ${valuesOf([
          pack.id,
          record.kind,
          record.id,
          record.name,
          record.aliases.join(' '),
          record.summary,
          record.text ?? ''
        ])}`);

      this.indexRecordFacets(pack.id, record);

      for (const relationship of record.relationships) {
        runStatement(
          this.db.insert(compendiumRelationships).values({
            packId: pack.id,
            sourceKind: record.kind,
            sourceId: record.id,
            relationshipKind: relationship.kind,
            targetKind: relationship.target.kind,
            targetId: relationship.target.id,
            qualifiersJson: JSON.stringify(relationship.qualifiers)
          })
        );
      }
    }
  }

  private indexRecordFacets(packId: string, record: PackCompendiumRecord): void {
    for (const facet of record.facets) {
      for (const values of facetValueRows(facet)) {
        runStatement(
          this.db.insert(compendiumFacets).values({
            packId,
            kind: record.kind,
            recordId: record.id,
            facetKey: facet.key,
            facetType: facet.type,
            ...values
          })
        );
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
      this.runRawStatement(sql`
        INSERT OR REPLACE INTO play_bundle_recipes
          (pack_id, recipe_id, seed_kinds_json, include_direct_linked_rules, relationship_kinds_json, allow_followup_hop, max_records, max_rules_sections, max_relationships)
        ${valuesOf([
          pack.id,
          recipe.id,
          JSON.stringify(recipe.seedKinds),
          recipe.includeDirectLinkedRules ? 1 : 0,
          JSON.stringify(recipe.relationshipKinds),
          recipe.allowFollowupHop ? 1 : 0,
          recipe.maxRecords,
          recipe.maxRulesSections,
          recipe.maxRelationships
        ])}`);
    }
  }
}
