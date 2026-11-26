import { describe, expect, it } from 'vitest';
import { createDatabase } from '../../src/db/database.js';
import {
  isInvalidSearchTermError,
  normalizeSearchTerm
} from '../../src/rules/rules-service/fts-query.js';

function openFtsTable() {
  const db = createDatabase(':memory:');

  db.exec('CREATE VIRTUAL TABLE sections USING fts5(body)');
  db.prepare('INSERT INTO sections (body) VALUES (?)').run(
    'Roll initiative at the start of combat.'
  );

  return db;
}

/** Runs the statement and returns what better-sqlite3 throws. */
function captureError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }

  throw new Error('Expected the statement to throw');
}

describe('isInvalidSearchTermError', () => {
  it.each(['"initiative', 'initiative AND', '(', 'NEAR('])(
    'recognizes the error SQLite throws for the raw term %j',
    (term) => {
      const db = openFtsTable();
      const error = captureError(() =>
        db.prepare('SELECT * FROM sections WHERE sections MATCH ?').all(term)
      );

      expect(isInvalidSearchTermError(error)).toBe(true);
    }
  );

  it('rejects other SQLite errors that share the SQLITE_ERROR code', () => {
    const db = openFtsTable();
    const error = captureError(() => db.prepare('SELECT * FROM missing_table').all());

    expect(error).toMatchObject({ code: 'SQLITE_ERROR' });
    expect(isInvalidSearchTermError(error)).toBe(false);
  });

  it('rejects errors that only repeat the FTS5 message', () => {
    expect(isInvalidSearchTermError(new Error('fts5: syntax error near "AND"'))).toBe(false);
    expect(isInvalidSearchTermError('unterminated string')).toBe(false);
  });
});

describe('normalizeSearchTerm', () => {
  it.each(['"initiative', 'initiative AND', 'say "hello"'])(
    'quotes %j so FTS5 can parse it',
    (term) => {
      const db = openFtsTable();

      expect(() =>
        db.prepare('SELECT * FROM sections WHERE sections MATCH ?').all(normalizeSearchTerm(term))
      ).not.toThrow();
    }
  );
});
