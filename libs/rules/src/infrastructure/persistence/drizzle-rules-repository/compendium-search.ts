import { and, asc, eq, sql } from 'drizzle-orm';
import {
  compendiumFacets,
  compendiumRecords,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import { isInvalidSearchTermError, normalizeSearchTerm } from './fts-query';
import {
  COMPENDIUM_RECORD_COLUMNS,
  compendiumRecordRow,
  facetMatchRow,
  materializeRecord,
  type CompendiumRecordRow
} from './rows';
import type {
  CompendiumFilter,
  CompendiumRecord,
  SearchCompendiumInput
} from '../../../domain/rules-lookup.types';

/** Searches the compendium records of one kind in a pack, by full text and by facets. */
export class CompendiumSearch {
  constructor(private readonly db: DrizzleDb) {}

  /**
   * Lists the records of one kind in the pack, narrowed by an optional full-text query and by
   * facet filters that must all match.
   */
  search(input: SearchCompendiumInput): CompendiumRecord[] {
    const query = input.query?.trim();
    let baseRows: CompendiumRecordRow[];

    if (!query) {
      baseRows = this.listRowsByKind(input);
    } else {
      try {
        baseRows = this.searchRowsByText(input, normalizeSearchTerm(query));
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

  private listRowsByKind(input: SearchCompendiumInput): CompendiumRecordRow[] {
    return selectRows(
      this.db
        .select(COMPENDIUM_RECORD_COLUMNS)
        .from(compendiumRecords)
        .where(
          and(eq(compendiumRecords.packId, input.packId), eq(compendiumRecords.kind, input.kind))
        )
        .orderBy(asc(sql`${compendiumRecords.name} COLLATE NOCASE`)),
      compendiumRecordRow
    );
  }

  /**
   * The records of one kind in the pack that match `term`, best match first.
   * `compendium_records_fts` is an FTS5 table, which the Drizzle schema cannot declare, so the
   * query names its columns in raw `sql`.
   */
  private searchRowsByText(input: SearchCompendiumInput, term: string): CompendiumRecordRow[] {
    return selectRows(
      this.db
        .select(COMPENDIUM_RECORD_COLUMNS)
        .from(sql`compendium_records_fts`)
        .innerJoin(
          compendiumRecords,
          and(
            eq(compendiumRecords.packId, sql`compendium_records_fts.pack_id`),
            eq(compendiumRecords.kind, sql`compendium_records_fts.kind`),
            eq(compendiumRecords.recordId, sql`compendium_records_fts.record_id`)
          )
        )
        .where(
          and(
            sql`compendium_records_fts.pack_id = ${input.packId}`,
            sql`compendium_records_fts.kind = ${input.kind}`,
            sql`compendium_records_fts MATCH ${term}`
          )
        )
        .orderBy(sql`rank`),
      compendiumRecordRow
    );
  }

  /** The ids of records of `kind` whose facet matches `filter`; booleans are stored as 0 or 1. */
  private listFacetMatchIds(input: SearchCompendiumInput, filter: CompendiumFilter): Set<string> {
    const valueMatches =
      typeof filter.equals === 'number'
        ? eq(compendiumFacets.numberValue, filter.equals)
        : typeof filter.equals === 'boolean'
          ? eq(compendiumFacets.booleanValue, filter.equals ? 1 : 0)
          : eq(compendiumFacets.stringValue, filter.equals);
    const rows = selectRows(
      this.db
        .select({ recordId: compendiumFacets.recordId })
        .from(compendiumFacets)
        .where(
          and(
            eq(compendiumFacets.packId, input.packId),
            eq(compendiumFacets.kind, input.kind),
            eq(compendiumFacets.facetKey, filter.key),
            valueMatches
          )
        ),
      facetMatchRow
    );

    return new Set(rows.map((row) => row.recordId));
  }
}
