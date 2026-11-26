import type { GameDb } from '../../db/database.js';
import { isInvalidSearchTermError, normalizeSearchTerm } from './fts-query.js';
import { materializeRecord, type CompendiumRecordRow } from './rows.js';
import type { CompendiumRecord, SearchCompendiumInput } from './types.js';

type CompendiumSearchStatements = ReturnType<typeof prepareCompendiumSearchStatements>;

export function prepareCompendiumSearchStatements(db: GameDb) {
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

  return {
    listCompendiumRowsByKind,
    searchCompendiumRowsByText,
    listStringFacetMatches,
    listNumberFacetMatches,
    listBooleanFacetMatches
  };
}

/**
 * Lists the records of one kind in the pack, narrowed by an optional full-text query and by
 * facet filters that must all match.
 */
export function searchCompendium(
  statements: CompendiumSearchStatements,
  input: SearchCompendiumInput
): CompendiumRecord[] {
  const query = input.query?.trim();
  let baseRows: CompendiumRecordRow[];

  if (!query) {
    baseRows = statements.listCompendiumRowsByKind.all(
      input.packId,
      input.kind
    ) as CompendiumRecordRow[];
  } else {
    try {
      baseRows = statements.searchCompendiumRowsByText.all(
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
        ? (statements.listNumberFacetMatches.all(
            input.packId,
            input.kind,
            filter.key,
            filter.equals
          ) as Array<{ recordId: string }>)
        : typeof filter.equals === 'boolean'
          ? (statements.listBooleanFacetMatches.all(
              input.packId,
              input.kind,
              filter.key,
              filter.equals ? 1 : 0
            ) as Array<{ recordId: string }>)
          : (statements.listStringFacetMatches.all(
              input.packId,
              input.kind,
              filter.key,
              filter.equals
            ) as Array<{ recordId: string }>);
    const facetIds = new Set(facetRows.map((row) => row.recordId));

    allowedIds = new Set([...allowedIds].filter((recordId) => facetIds.has(recordId)));
  }

  return baseRows.filter((row) => allowedIds.has(row.id)).map((row) => materializeRecord(row));
}
