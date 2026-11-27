import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import { isInvalidSearchTermError, normalizeSearchTerm } from './fts-query.js';
import {
  compendiumRecordRowSchema,
  facetMatchRowSchema,
  materializeRecord,
  type CompendiumRecordRow,
  type FacetMatchRow
} from './rows.js';
import type { CompendiumFilter, CompendiumRecord, SearchCompendiumInput } from './types.js';

type FacetValueColumn = 'string_value' | 'number_value' | 'boolean_value';

function prepareFacetMatchQuery(
  db: GameDb,
  valueColumn: FacetValueColumn
): RowQuery<FacetMatchRow> {
  return prepareRowQuery(db, {
    label: 'compendium facet match',
    row: facetMatchRowSchema,
    sql: `SELECT record_id AS recordId
          FROM compendium_facets
          WHERE pack_id = ? AND kind = ? AND facet_key = ? AND ${valueColumn} = ?`
  });
}

/** Searches the compendium records of one kind in a pack, by full text and by facets. */
export class CompendiumSearch {
  private readonly listRowsByKind: RowQuery<CompendiumRecordRow>;
  private readonly searchRowsByText: RowQuery<CompendiumRecordRow>;
  private readonly listStringFacetMatches: RowQuery<FacetMatchRow>;
  private readonly listNumberFacetMatches: RowQuery<FacetMatchRow>;
  private readonly listBooleanFacetMatches: RowQuery<FacetMatchRow>;

  constructor(db: GameDb) {
    this.listRowsByKind = prepareRowQuery(db, {
      label: 'compendium record',
      row: compendiumRecordRowSchema,
      sql: `SELECT kind,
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
    });
    this.searchRowsByText = prepareRowQuery(db, {
      label: 'compendium record',
      row: compendiumRecordRowSchema,
      sql: `SELECT records.kind,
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
    });
    this.listStringFacetMatches = prepareFacetMatchQuery(db, 'string_value');
    this.listNumberFacetMatches = prepareFacetMatchQuery(db, 'number_value');
    this.listBooleanFacetMatches = prepareFacetMatchQuery(db, 'boolean_value');
  }

  /**
   * Lists the records of one kind in the pack, narrowed by an optional full-text query and by
   * facet filters that must all match.
   */
  search(input: SearchCompendiumInput): CompendiumRecord[] {
    const query = input.query?.trim();
    let baseRows: CompendiumRecordRow[];

    if (!query) {
      baseRows = this.listRowsByKind.all(input.packId, input.kind);
    } else {
      try {
        baseRows = this.searchRowsByText.all(input.packId, input.kind, normalizeSearchTerm(query));
      } catch (error) {
        if (isInvalidSearchTermError(error)) {
          return [];
        }

        throw error;
      }
    }

    let allowedIds = new Set(baseRows.map((row) => row.id));

    for (const filter of input.filters ?? []) {
      const facetIds = this.listFacetMatchIds(input, filter);

      allowedIds = new Set([...allowedIds].filter((recordId) => facetIds.has(recordId)));
    }

    return baseRows.filter((row) => allowedIds.has(row.id)).map((row) => materializeRecord(row));
  }

  /** The ids of records of `kind` whose facet matches `filter`; booleans are stored as 0 or 1. */
  private listFacetMatchIds(input: SearchCompendiumInput, filter: CompendiumFilter): Set<string> {
    const rows =
      typeof filter.equals === 'number'
        ? this.listNumberFacetMatches.all(input.packId, input.kind, filter.key, filter.equals)
        : typeof filter.equals === 'boolean'
          ? this.listBooleanFacetMatches.all(
              input.packId,
              input.kind,
              filter.key,
              filter.equals ? 1 : 0
            )
          : this.listStringFacetMatches.all(input.packId, input.kind, filter.key, filter.equals);

    return new Set(rows.map((row) => row.recordId));
  }
}
