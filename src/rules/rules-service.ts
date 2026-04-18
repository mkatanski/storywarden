import type { GameDb } from '../db/database.js';
import type { RulesPack } from './rules-pack.js';

type RulesSectionResult = {
  packId: string;
  sectionId: string;
  title: string;
  text: string;
};

type RulesSearchOptions = {
  packId?: string;
};

export function createRulesService(db: GameDb) {
  const insertSection = db.prepare(
    'INSERT OR REPLACE INTO rules_sections (pack_id, section_id, title, text) VALUES (?, ?, ?, ?)'
  );
  const insertFts = db.prepare(
    'INSERT INTO rules_sections_fts (pack_id, section_id, title, text) VALUES (?, ?, ?, ?)'
  );
  const clearSections = db.prepare('DELETE FROM rules_sections WHERE pack_id = ?');
  const clearFts = db.prepare('DELETE FROM rules_sections_fts WHERE pack_id = ?');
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
  const indexPackTx = db.transaction((pack: RulesPack) => {
    const seenSectionIds = new Set<string>();

    clearSections.run(pack.id);
    clearFts.run(pack.id);

    for (const section of pack.sections) {
      if (seenSectionIds.has(section.id)) {
        throw new Error(`Duplicate rules section id: ${section.id}`);
      }

      seenSectionIds.add(section.id);
      insertSection.run(pack.id, section.id, section.title, section.text);
      insertFts.run(pack.id, section.id, section.title, section.text);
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
    }
  };
}
