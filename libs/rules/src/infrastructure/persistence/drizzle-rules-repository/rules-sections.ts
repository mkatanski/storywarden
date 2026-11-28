import { and, eq, sql } from 'drizzle-orm';
import { rulesSections, selectRow, selectRows, type DrizzleDb } from '@storywarden/core/database';
import { isInvalidSearchTermError, normalizeSearchTerm } from './fts-query';
import {
  RULES_SECTION_COLUMNS,
  rulesSectionHitRow,
  rulesSectionRow,
  type RulesSectionRow
} from './rows';
import type { RulesSearchInput, RulesSectionResult } from '../../../domain/rules-lookup.types';

// `rules_sections_fts` is an FTS5 table, which the Drizzle schema cannot declare, so the search
// reads its columns as raw `sql` fields.
const SECTION_HIT_FIELDS = {
  packId: sql`pack_id`,
  sectionId: sql`section_id`,
  title: sql`title`,
  text: sql`text`
};

/** The indexed rules sections: full-text search, and one section by id for play bundles. */
export class RulesSections {
  constructor(private readonly db: DrizzleDb) {}

  /**
   * Full-text search over the rules sections of one pack; an FTS syntax error in the term yields
   * no hits instead of an error.
   */
  search({ packId, term }: RulesSearchInput): RulesSectionResult[] {
    if (term.trim() === '') {
      return [];
    }

    try {
      return selectRows(
        this.db
          .select(SECTION_HIT_FIELDS)
          .from(sql`rules_sections_fts`)
          .where(
            and(
              sql`pack_id = ${packId}`,
              sql`rules_sections_fts MATCH ${normalizeSearchTerm(term)}`
            )
          )
          .orderBy(sql`rank`),
        rulesSectionHitRow
      );
    } catch (error) {
      if (isInvalidSearchTermError(error)) {
        return [];
      }

      throw error;
    }
  }

  /** The stored row of one section of the pack, or `undefined` when the pack has no such id. */
  getRowById(packId: string, sectionId: string): RulesSectionRow | undefined {
    return selectRow(
      this.db
        .select(RULES_SECTION_COLUMNS)
        .from(rulesSections)
        .where(and(eq(rulesSections.packId, packId), eq(rulesSections.sectionId, sectionId))),
      rulesSectionRow
    );
  }
}
