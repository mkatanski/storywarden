import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import { isInvalidSearchTermError, normalizeSearchTerm } from './fts-query.js';
import { rulesSectionHitRowSchema, rulesSectionRowSchema, type RulesSectionRow } from './rows.js';
import type { RulesSearchOptions, RulesSectionResult } from './types.js';

/** The indexed rules sections: full-text search, and one section by id for play bundles. */
export class RulesSections {
  private readonly searchSections: RowQuery<RulesSectionResult>;
  private readonly searchSectionsByPack: RowQuery<RulesSectionResult>;
  private readonly selectById: RowQuery<RulesSectionRow>;

  constructor(db: GameDb) {
    this.searchSections = prepareRowQuery(db, {
      label: 'rules section search hit',
      row: rulesSectionHitRowSchema,
      sql: `SELECT pack_id AS packId, section_id AS sectionId, title, text
            FROM rules_sections_fts
            WHERE rules_sections_fts MATCH ?
            ORDER BY rank`
    });
    this.searchSectionsByPack = prepareRowQuery(db, {
      label: 'rules section search hit',
      row: rulesSectionHitRowSchema,
      sql: `SELECT pack_id AS packId, section_id AS sectionId, title, text
            FROM rules_sections_fts
            WHERE pack_id = ?
              AND rules_sections_fts MATCH ?
            ORDER BY rank`
    });
    this.selectById = prepareRowQuery(db, {
      label: 'rules section',
      row: rulesSectionRowSchema,
      sql: `SELECT section_id AS id,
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
    });
  }

  /**
   * Full-text search over rules sections. With `options.packId` the search stays inside that
   * pack; an FTS syntax error in the term yields no hits instead of an error.
   */
  search(term: string, options: RulesSearchOptions): RulesSectionResult[] {
    if (term.trim() === '') {
      return [];
    }

    const normalizedTerm = normalizeSearchTerm(term);

    try {
      return options.packId
        ? this.searchSectionsByPack.all(options.packId, normalizedTerm)
        : this.searchSections.all(normalizedTerm);
    } catch (error) {
      if (isInvalidSearchTermError(error)) {
        return [];
      }

      throw error;
    }
  }

  /** The stored row of one section of the pack, or `undefined` when the pack has no such id. */
  getRowById(packId: string, sectionId: string): RulesSectionRow | undefined {
    return this.selectById.get(packId, sectionId);
  }
}
