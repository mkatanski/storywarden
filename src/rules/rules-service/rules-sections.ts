import type { GameDb } from '../../db/database.js';
import { isInvalidSearchTermError, normalizeSearchTerm } from './fts-query.js';
import type { PreparedStatement, RulesSearchOptions, RulesSectionResult } from './types.js';

export type RulesSectionStatements = ReturnType<typeof prepareRulesSectionStatements>;

type SectionSearchStatements = {
  searchSections: PreparedStatement;
  searchSectionsByPack: PreparedStatement;
};

export function prepareRulesSectionStatements(db: GameDb) {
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

  return { searchSections, searchSectionsByPack, getRuleSectionById };
}

/**
 * Full-text search over rules sections. With `options.packId` the search stays inside that
 * pack; an FTS syntax error in the term yields no hits instead of an error.
 */
export function searchRulesSections(
  statements: SectionSearchStatements,
  term: string,
  options: RulesSearchOptions
): RulesSectionResult[] {
  if (term.trim() === '') {
    return [];
  }

  const normalizedTerm = normalizeSearchTerm(term);

  try {
    return (
      options.packId
        ? statements.searchSectionsByPack.all(options.packId, normalizedTerm)
        : statements.searchSections.all(normalizedTerm)
    ) as RulesSectionResult[];
  } catch (error) {
    if (isInvalidSearchTermError(error)) {
      return [];
    }

    throw error;
  }
}
