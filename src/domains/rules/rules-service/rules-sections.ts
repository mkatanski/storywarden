import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';
import { isInvalidSearchTermError, normalizeSearchTerm } from './fts-query.js';
import { rulesSectionHitRowSchema, rulesSectionRowSchema } from './rows.js';
import type { RulesSearchOptions, RulesSectionResult } from './types.js';

export type RulesSectionStatements = ReturnType<typeof prepareRulesSectionStatements>;

type SectionSearchStatements = Pick<
  RulesSectionStatements,
  'searchSections' | 'searchSectionsByPack'
>;

export function prepareRulesSectionStatements(db: GameDb) {
  const searchSections = prepareRowQuery(db, {
    label: 'rules section search hit',
    row: rulesSectionHitRowSchema,
    sql: `SELECT pack_id AS packId, section_id AS sectionId, title, text
          FROM rules_sections_fts
          WHERE rules_sections_fts MATCH ?
          ORDER BY rank`
  });
  const searchSectionsByPack = prepareRowQuery(db, {
    label: 'rules section search hit',
    row: rulesSectionHitRowSchema,
    sql: `SELECT pack_id AS packId, section_id AS sectionId, title, text
          FROM rules_sections_fts
          WHERE pack_id = ?
            AND rules_sections_fts MATCH ?
          ORDER BY rank`
  });
  const getRuleSectionById = prepareRowQuery(db, {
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
    return options.packId
      ? statements.searchSectionsByPack.all(options.packId, normalizedTerm)
      : statements.searchSections.all(normalizedTerm);
  } catch (error) {
    if (isInvalidSearchTermError(error)) {
      return [];
    }

    throw error;
  }
}
