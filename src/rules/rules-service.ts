import type { GameDb } from '../db/database.js';
import type { RulesPack } from './rules-pack.js';

type PackScopedRef = {
  kind: string;
  id: string;
};

type SourceAttribution = {
  sourceId: string;
  citation: string;
  locator?: string;
  excerptRef?: string;
};

type FacetValue =
  | { key: string; type: 'string'; value: string }
  | { key: string; type: 'string[]'; values: string[] }
  | { key: string; type: 'number'; value: number }
  | { key: string; type: 'boolean'; value: boolean };

type RelationshipEdge = {
  kind: string;
  target: PackScopedRef;
  qualifiers: FacetValue[];
};

type RulesSectionResult = {
  packId: string;
  sectionId: string;
  title: string;
  text: string;
};

type RulesSectionRecord = {
  id: string;
  title: string;
  summary?: string;
  text: string;
  sectionType?: string;
  tags: string[];
  linkedRules: PackScopedRef[];
  relationships: RelationshipEdge[];
  source: SourceAttribution[];
};

type CompendiumRecord = {
  kind: string;
  id: string;
  name: string;
  aliases: string[];
  summary: string;
  text?: string;
  tags: string[];
  facets: FacetValue[];
  linkedRules: PackScopedRef[];
  relationships: RelationshipEdge[];
  source: SourceAttribution[];
  data: unknown;
};

type CompendiumRelationship = {
  kind: string;
  source: PackScopedRef;
  target: PackScopedRef;
  qualifiers: FacetValue[];
};

type RulesSearchOptions = {
  packId?: string;
};

type CompendiumLookupInput = {
  packId: string;
  kind: string;
  idOrName: string;
};

type CompendiumFilter = {
  key: string;
  equals: string | number | boolean;
};

type SearchCompendiumInput = {
  packId: string;
  kind: string;
  query?: string;
  filters?: CompendiumFilter[];
};

type GetRelatedInput = {
  packId: string;
  ref: PackScopedRef;
  direction?: 'outbound' | 'reverse';
  relationshipKinds?: string[];
  targetKinds?: string[];
  limit?: number;
};

type RelatedRecordResult = {
  relationship: CompendiumRelationship;
  record: CompendiumRecord;
};

type PlayBundleRecipe = {
  id: string;
  seedKinds: string[];
  includeDirectLinkedRules: boolean;
  relationshipKinds: string[];
  allowFollowupHop: boolean;
  maxRecords: number;
  maxRulesSections: number;
  maxRelationships: number;
};

type BuildPlayBundleInput = {
  packId: string;
  recipeId: string;
  focusRefs: PackScopedRef[];
};

type PlayBundle = {
  recipeId: string;
  focusRefs: PackScopedRef[];
  records: CompendiumRecord[];
  rulesSections: RulesSectionRecord[];
  relationships: CompendiumRelationship[];
};

type RulesSectionRow = {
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

type CompendiumRecordRow = {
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

type CompendiumRelationshipRow = {
  relationshipKind: string;
  sourceKind: string;
  sourceId: string;
  targetKind: string;
  targetId: string;
  qualifiersJson: string;
};

type PlayBundleRecipeRow = {
  id: string;
  seedKindsJson: string;
  includeDirectLinkedRules: number;
  relationshipKindsJson: string;
  allowFollowupHop: number;
  maxRecords: number;
  maxRulesSections: number;
  maxRelationships: number;
};

function parseJson<T>(value: string): T {
  return JSON.parse(value) as T;
}

export function createRulesService(db: GameDb) {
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
  const searchSections = db.prepare(
    `SELECT pack_id AS packId, section_id AS sectionId, title, text
     FROM rules_sections_fts
     WHERE rules_sections_fts MATCH ?
     ORDER BY rank`
  );
  const searchSectionsByPack = db.prepare(
    `SELECT pack_id AS packId, section_id AS sectionId, title, text
     FROM rules_sections_fts
     WHERE pack_id = ?
       AND rules_sections_fts MATCH ?
     ORDER BY rank`
  );
  const getRuleSectionById = db.prepare(
    `SELECT section_id AS id,
            title,
            summary,
            text,
            section_type AS sectionType,
            tags_json AS tagsJson,
            linked_rules_json AS linkedRulesJson,
            relationships_json AS relationshipsJson,
            source_json AS sourceJson
     FROM rules_sections
     WHERE pack_id = ? AND section_id = ?`
  );
  const getCompendiumById = db.prepare(
    `SELECT kind,
            record_id AS id,
            name,
            aliases_json AS aliasesJson,
            summary,
            text,
            tags_json AS tagsJson,
            facets_json AS facetsJson,
            linked_rules_json AS linkedRulesJson,
            relationships_json AS relationshipsJson,
            source_json AS sourceJson,
            data_json AS dataJson
     FROM compendium_records
     WHERE pack_id = ? AND kind = ? AND record_id = ?`
  );
  const getCompendiumByName = db.prepare(
    `SELECT kind,
            record_id AS id,
            name,
            aliases_json AS aliasesJson,
            summary,
            text,
            tags_json AS tagsJson,
            facets_json AS facetsJson,
            linked_rules_json AS linkedRulesJson,
            relationships_json AS relationshipsJson,
            source_json AS sourceJson,
            data_json AS dataJson
     FROM compendium_records
     WHERE pack_id = ? AND kind = ? AND name = ? COLLATE NOCASE
     LIMIT 1`
  );
  const getCompendiumByAlias = db.prepare(
    `SELECT records.kind,
            records.record_id AS id,
            records.name,
            records.aliases_json AS aliasesJson,
            records.summary,
            records.text,
            records.tags_json AS tagsJson,
            records.facets_json AS facetsJson,
            records.linked_rules_json AS linkedRulesJson,
            records.relationships_json AS relationshipsJson,
            records.source_json AS sourceJson,
            records.data_json AS dataJson
     FROM compendium_records AS records
     JOIN json_each(records.aliases_json) AS aliases
       ON 1 = 1
     WHERE records.pack_id = ?
       AND records.kind = ?
       AND lower(CAST(aliases.value AS TEXT)) = lower(?)
     LIMIT 1`
  );
  const listCompendiumRowsByKind = db.prepare(
    `SELECT kind,
            record_id AS id,
            name,
            aliases_json AS aliasesJson,
            summary,
            text,
            tags_json AS tagsJson,
            facets_json AS facetsJson,
            linked_rules_json AS linkedRulesJson,
            relationships_json AS relationshipsJson,
            source_json AS sourceJson,
            data_json AS dataJson
     FROM compendium_records
     WHERE pack_id = ? AND kind = ?
     ORDER BY name COLLATE NOCASE ASC`
  );
  const searchCompendiumRowsByText = db.prepare(
    `SELECT records.kind,
            records.record_id AS id,
            records.name,
            records.aliases_json AS aliasesJson,
            records.summary,
            records.text,
            records.tags_json AS tagsJson,
            records.facets_json AS facetsJson,
            records.linked_rules_json AS linkedRulesJson,
            records.relationships_json AS relationshipsJson,
            records.source_json AS sourceJson,
            records.data_json AS dataJson
     FROM compendium_records_fts
     JOIN compendium_records AS records
       ON records.pack_id = compendium_records_fts.pack_id
      AND records.kind = compendium_records_fts.kind
      AND records.record_id = compendium_records_fts.record_id
     WHERE compendium_records_fts.pack_id = ?
       AND compendium_records_fts.kind = ?
       AND compendium_records_fts MATCH ?
     ORDER BY rank`
  );
  const listStringFacetMatches = db.prepare(
    `SELECT record_id AS recordId
     FROM compendium_facets
     WHERE pack_id = ? AND kind = ? AND facet_key = ? AND string_value = ?`
  );
  const listNumberFacetMatches = db.prepare(
    `SELECT record_id AS recordId
     FROM compendium_facets
     WHERE pack_id = ? AND kind = ? AND facet_key = ? AND number_value = ?`
  );
  const listBooleanFacetMatches = db.prepare(
    `SELECT record_id AS recordId
     FROM compendium_facets
     WHERE pack_id = ? AND kind = ? AND facet_key = ? AND boolean_value = ?`
  );
  const listOutboundRelationships = db.prepare(
    `SELECT relationship_kind AS relationshipKind,
            source_kind AS sourceKind,
            source_id AS sourceId,
            target_kind AS targetKind,
            target_id AS targetId,
            qualifiers_json AS qualifiersJson
     FROM compendium_relationships
     WHERE pack_id = ? AND source_kind = ? AND source_id = ?
     ORDER BY relationship_kind, target_kind, target_id`
  );
  const listReverseRelationships = db.prepare(
    `SELECT relationship_kind AS relationshipKind,
            source_kind AS sourceKind,
            source_id AS sourceId,
            target_kind AS targetKind,
            target_id AS targetId,
            qualifiers_json AS qualifiersJson
     FROM compendium_relationships
     WHERE pack_id = ? AND target_kind = ? AND target_id = ?
     ORDER BY relationship_kind, source_kind, source_id`
  );
  const getPlayBundleRecipe = db.prepare(
    `SELECT recipe_id AS id,
            seed_kinds_json AS seedKindsJson,
            include_direct_linked_rules AS includeDirectLinkedRules,
            relationship_kinds_json AS relationshipKindsJson,
            allow_followup_hop AS allowFollowupHop,
            max_records AS maxRecords,
            max_rules_sections AS maxRulesSections,
            max_relationships AS maxRelationships
     FROM play_bundle_recipes
     WHERE pack_id = ? AND recipe_id = ?`
  );
  const indexPackTx = db.transaction((pack: RulesPack) => {
    const seenSectionIds = new Set<string>();
    const seenCompendiumRecordIds = new Set<string>();
    const seenRecipeIds = new Set<string>();

    clearSections.run(pack.id);
    clearFts.run(pack.id);
    clearCompendiumRecords.run(pack.id);
    clearCompendiumFacets.run(pack.id);
    clearCompendiumRelationships.run(pack.id);
    clearCompendiumFts.run(pack.id);
    clearPlayBundleRecipes.run(pack.id);

    for (const section of pack.sections) {
      if (seenSectionIds.has(section.id)) {
        throw new Error(`Duplicate rules section id: ${section.id}`);
      }

      seenSectionIds.add(section.id);
      insertSection.run(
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
      insertFts.run(
        pack.id,
        section.id,
        section.title,
        section.summary ?? '',
        section.text
      );
    }

    for (const record of pack.compendium?.records ?? []) {
      const recordRef = `${record.kind}:${record.id}`;

      if (seenCompendiumRecordIds.has(recordRef)) {
        throw new Error(`Duplicate compendium record id: ${recordRef}`);
      }

      seenCompendiumRecordIds.add(recordRef);
      insertCompendiumRecord.run(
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
      insertCompendiumFts.run(
        pack.id,
        record.kind,
        record.id,
        record.name,
        (record.aliases ?? []).join(' '),
        record.summary,
        record.text ?? ''
      );

      for (const facet of record.facets ?? []) {
        switch (facet.type) {
          case 'string':
            insertCompendiumFacet.run(
              pack.id,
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
              insertCompendiumFacet.run(
                pack.id,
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
            insertCompendiumFacet.run(
              pack.id,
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
            insertCompendiumFacet.run(
              pack.id,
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

      for (const relationship of record.relationships ?? []) {
        insertCompendiumRelationship.run(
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

    for (const recipe of pack.compendium?.recipes ?? []) {
      if (seenRecipeIds.has(recipe.id)) {
        throw new Error(`Duplicate play bundle recipe id: ${recipe.id}`);
      }

      seenRecipeIds.add(recipe.id);
      insertPlayBundleRecipe.run(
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
  });

  function normalizeSearchTerm(term: string): string {
    return `"${term.replaceAll('"', '""')}"`;
  }

  function isInvalidSearchTermError(error: unknown): boolean {
    return (
      error instanceof Error &&
      (error.message === 'unterminated string' ||
        error.message.startsWith('fts5: syntax error'))
    );
  }

  function materializeRulesSection(row: RulesSectionRow): RulesSectionRecord {
    return {
      id: row.id,
      title: row.title,
      ...(row.summary ? { summary: row.summary } : {}),
      text: row.text,
      ...(row.sectionType ? { sectionType: row.sectionType } : {}),
      tags: parseJson<string[]>(row.tagsJson),
      linkedRules: parseJson<PackScopedRef[]>(row.linkedRulesJson),
      relationships: parseJson<RelationshipEdge[]>(row.relationshipsJson),
      source: parseJson<SourceAttribution[]>(row.sourceJson)
    };
  }

  function materializeRecord(row: CompendiumRecordRow): CompendiumRecord {
    return {
      kind: row.kind,
      id: row.id,
      name: row.name,
      aliases: parseJson<string[]>(row.aliasesJson),
      summary: row.summary,
      ...(row.text ? { text: row.text } : {}),
      tags: parseJson<string[]>(row.tagsJson),
      facets: parseJson<FacetValue[]>(row.facetsJson),
      linkedRules: parseJson<PackScopedRef[]>(row.linkedRulesJson),
      relationships: parseJson<RelationshipEdge[]>(row.relationshipsJson),
      source: parseJson<SourceAttribution[]>(row.sourceJson),
      data: parseJson<unknown>(row.dataJson)
    };
  }

  function materializeRelationship(row: CompendiumRelationshipRow): CompendiumRelationship {
    return {
      kind: row.relationshipKind,
      source: { kind: row.sourceKind, id: row.sourceId },
      target: { kind: row.targetKind, id: row.targetId },
      qualifiers: parseJson<FacetValue[]>(row.qualifiersJson)
    };
  }

  function materializeRecipe(row: PlayBundleRecipeRow): PlayBundleRecipe {
    return {
      id: row.id,
      seedKinds: parseJson<string[]>(row.seedKindsJson),
      includeDirectLinkedRules: Boolean(row.includeDirectLinkedRules),
      relationshipKinds: parseJson<string[]>(row.relationshipKindsJson),
      allowFollowupHop: Boolean(row.allowFollowupHop),
      maxRecords: row.maxRecords,
      maxRulesSections: row.maxRulesSections,
      maxRelationships: row.maxRelationships
    };
  }

  function getRelatedRecords(input: GetRelatedInput): RelatedRecordResult[] {
    const limit = Math.max(0, input.limit ?? 20);
    const rows = (input.direction === 'reverse'
      ? listReverseRelationships.all(input.packId, input.ref.kind, input.ref.id)
      : listOutboundRelationships.all(input.packId, input.ref.kind, input.ref.id)) as CompendiumRelationshipRow[];

    const results: RelatedRecordResult[] = [];

    for (const row of rows) {
      if (results.length >= limit) {
        break;
      }

      const relatedKind = input.direction === 'reverse' ? row.sourceKind : row.targetKind;
      const relatedId = input.direction === 'reverse' ? row.sourceId : row.targetId;

      if (
        input.relationshipKinds &&
        !input.relationshipKinds.includes(row.relationshipKind)
      ) {
        continue;
      }

      if (input.targetKinds && !input.targetKinds.includes(relatedKind)) {
        continue;
      }

      const relatedRow = getCompendiumById.get(
        input.packId,
        relatedKind,
        relatedId
      ) as CompendiumRecordRow | undefined;

      if (!relatedRow) {
        continue;
      }

      results.push({
        relationship: materializeRelationship(row),
        record: materializeRecord(relatedRow)
      });
    }

    return results;
  }

  return {
    indexPack(pack: RulesPack) {
      indexPackTx(pack);
    },
    search(term: string, options: RulesSearchOptions = {}): RulesSectionResult[] {
      if (term.trim() === '') {
        return [];
      }

      const normalizedTerm = normalizeSearchTerm(term);

      try {
        return (options.packId
          ? searchSectionsByPack.all(options.packId, normalizedTerm)
          : searchSections.all(normalizedTerm)) as RulesSectionResult[];
      } catch (error) {
        if (isInvalidSearchTermError(error)) {
          return [];
        }

        throw error;
      }
    },
    getCompendiumEntry(input: CompendiumLookupInput): CompendiumRecord | null {
      const byId = getCompendiumById.get(
        input.packId,
        input.kind,
        input.idOrName
      ) as CompendiumRecordRow | undefined;

      if (byId) {
        return materializeRecord(byId);
      }

      const byName = getCompendiumByName.get(
        input.packId,
        input.kind,
        input.idOrName
      ) as CompendiumRecordRow | undefined;

      if (byName) {
        return materializeRecord(byName);
      }

      const byAlias = getCompendiumByAlias.get(
        input.packId,
        input.kind,
        input.idOrName
      ) as CompendiumRecordRow | undefined;

      return byAlias ? materializeRecord(byAlias) : null;
    },
    searchCompendium(input: SearchCompendiumInput): CompendiumRecord[] {
      const query = input.query?.trim();
      let baseRows: CompendiumRecordRow[];

      if (!query) {
        baseRows = listCompendiumRowsByKind.all(
          input.packId,
          input.kind
        ) as CompendiumRecordRow[];
      } else {
        try {
          baseRows = searchCompendiumRowsByText.all(
            input.packId,
            input.kind,
            normalizeSearchTerm(query)
          ) as CompendiumRecordRow[];
        } catch (error) {
          if (isInvalidSearchTermError(error)) {
            return [];
          }

          throw error;
        }
      }

      let allowedIds = new Set(baseRows.map((row) => row.id));

      for (const filter of input.filters ?? []) {
        const facetRows =
          typeof filter.equals === 'number'
            ? (listNumberFacetMatches.all(
                input.packId,
                input.kind,
                filter.key,
                filter.equals
              ) as Array<{ recordId: string }>)
            : typeof filter.equals === 'boolean'
              ? (listBooleanFacetMatches.all(
                  input.packId,
                  input.kind,
                  filter.key,
                  filter.equals ? 1 : 0
                ) as Array<{ recordId: string }>)
              : (listStringFacetMatches.all(
                  input.packId,
                  input.kind,
                  filter.key,
                  filter.equals
                ) as Array<{ recordId: string }>);
        const facetIds = new Set(facetRows.map((row) => row.recordId));

        allowedIds = new Set(
          [...allowedIds].filter((recordId) => facetIds.has(recordId))
        );
      }

      return baseRows
        .filter((row) => allowedIds.has(row.id))
        .map((row) => materializeRecord(row));
    },
    getRelated(input: GetRelatedInput): RelatedRecordResult[] {
      return getRelatedRecords(input);
    },
    buildPlayBundle(input: BuildPlayBundleInput): PlayBundle | null {
      const recipeRow = getPlayBundleRecipe.get(
        input.packId,
        input.recipeId
      ) as PlayBundleRecipeRow | undefined;

      if (!recipeRow) {
        return null;
      }

      const recipe = materializeRecipe(recipeRow);
      const seenRecordKeys = new Set<string>();
      const seenRuleSectionIds = new Set<string>();
      const seenRelationshipKeys = new Set<string>();
      const records: CompendiumRecord[] = [];
      const rulesSections: RulesSectionRecord[] = [];
      const relationships: CompendiumRelationship[] = [];

      for (const ref of input.focusRefs) {
        if (records.length >= recipe.maxRecords) {
          break;
        }

        if (!recipe.seedKinds.includes(ref.kind)) {
          continue;
        }

        const row = getCompendiumById.get(
          input.packId,
          ref.kind,
          ref.id
        ) as CompendiumRecordRow | undefined;

        if (!row) {
          continue;
        }

        const key = `${row.kind}:${row.id}`;
        if (seenRecordKeys.has(key)) {
          continue;
        }

        seenRecordKeys.add(key);
        records.push(materializeRecord(row));
      }

      const includeLinkedRulesFromRecords = (sourceRecords: CompendiumRecord[]) => {
        for (const record of sourceRecords) {
          for (const ref of record.linkedRules) {
            if (rulesSections.length >= recipe.maxRulesSections) {
              return;
            }

            if (ref.kind !== 'rules_section' || seenRuleSectionIds.has(ref.id)) {
              continue;
            }

            const row = getRuleSectionById.get(
              input.packId,
              ref.id
            ) as RulesSectionRow | undefined;

            if (!row) {
              continue;
            }

            seenRuleSectionIds.add(ref.id);
            rulesSections.push(materializeRulesSection(row));
          }
        }
      };
      const seedRecordKeys = new Set(records.map((record) => `${record.kind}:${record.id}`));

      if (recipe.includeDirectLinkedRules) {
        includeLinkedRulesFromRecords(records);
      }

      const collectRelatedRecords = (sourceRecords: CompendiumRecord[]) => {
        const newlyAddedRecords: CompendiumRecord[] = [];

        for (const record of sourceRecords) {
          if (relationships.length >= recipe.maxRelationships) {
            break;
          }

          const relatedEntries = getRelatedRecords({
            packId: input.packId,
            ref: { kind: record.kind, id: record.id },
            relationshipKinds: recipe.relationshipKinds,
            limit: recipe.maxRelationships - relationships.length
          });

          for (const entry of relatedEntries) {
            if (relationships.length >= recipe.maxRelationships) {
              break;
            }

            const relationshipKey = [
              entry.relationship.kind,
              entry.relationship.source.kind,
              entry.relationship.source.id,
              entry.relationship.target.kind,
              entry.relationship.target.id
            ].join(':');

            if (!seenRelationshipKeys.has(relationshipKey)) {
              seenRelationshipKeys.add(relationshipKey);
              relationships.push(entry.relationship);
            }

            const recordKey = `${entry.record.kind}:${entry.record.id}`;
            if (
              records.length < recipe.maxRecords &&
              !seenRecordKeys.has(recordKey)
            ) {
              seenRecordKeys.add(recordKey);
              records.push(entry.record);
              newlyAddedRecords.push(entry.record);
            }
          }
        }

        return newlyAddedRecords;
      };

      const followupSources = collectRelatedRecords([...records]);
      if (recipe.allowFollowupHop && followupSources.length > 0) {
        collectRelatedRecords(followupSources);
      }

      includeLinkedRulesFromRecords(
        records.filter((record) => !seedRecordKeys.has(`${record.kind}:${record.id}`))
      );

      return {
        recipeId: recipe.id,
        focusRefs: input.focusRefs,
        records,
        rulesSections,
        relationships
      };
    }
  };
}
