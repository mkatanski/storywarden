import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createDatabase } from '../../src/db/database.js';
import { parseJsonColumn, prepareExistsQuery, prepareRowQuery } from '../../src/db/row-query.js';

function createNotesDb() {
  const db = createDatabase(':memory:');

  db.exec(`
    CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT, rank INTEGER);
    INSERT INTO notes VALUES ('a', 'first', 1), ('b', NULL, 2);
  `);

  return db;
}

const noteRowSchema = z.object({
  id: z.string(),
  body: z.string().nullable(),
  rank: z.number().int()
});

describe('prepareRowQuery', () => {
  it('returns parsed rows and undefined when no row matches', () => {
    const db = createNotesDb();
    const getNote = prepareRowQuery(db, {
      label: 'note',
      row: noteRowSchema,
      sql: 'SELECT id, body, rank FROM notes WHERE id = ?'
    });
    const listNotes = prepareRowQuery(db, {
      label: 'note',
      row: noteRowSchema,
      sql: 'SELECT id, body, rank FROM notes ORDER BY rank'
    });

    expect(getNote.get('a')).toEqual({ id: 'a', body: 'first', rank: 1 });
    expect(getNote.get('missing')).toBeUndefined();
    expect(listNotes.all()).toEqual([
      { id: 'a', body: 'first', rank: 1 },
      { id: 'b', body: null, rank: 2 }
    ]);
  });

  it('names the rows and the column when a row does not match its schema', () => {
    const db = createNotesDb();
    db.prepare(`UPDATE notes SET rank = 'high' WHERE id = 'b'`).run();
    const listNotes = prepareRowQuery(db, {
      label: 'note',
      row: noteRowSchema,
      sql: 'SELECT id, body, rank FROM notes ORDER BY id'
    });
    const getNote = prepareRowQuery(db, {
      label: 'note',
      row: noteRowSchema,
      sql: 'SELECT id, body, rank FROM notes WHERE id = ?'
    });

    expect(() => listNotes.all()).toThrow(/Unexpected note row read from the database[\s\S]*rank/);
    expect(() => getNote.get('b')).toThrow(/Unexpected note row read from the database[\s\S]*rank/);
    expect(getNote.get('a')).toEqual({ id: 'a', body: 'first', rank: 1 });
  });
});

describe('prepareExistsQuery', () => {
  it('reports whether the query matches a row without reading its columns', () => {
    const db = createNotesDb();
    const noteExists = prepareExistsQuery(db, 'SELECT 1 FROM notes WHERE id = ?');
    const rankedNoteExists = prepareExistsQuery(db, 'SELECT body FROM notes WHERE rank = ?');

    expect(noteExists.exists('a')).toBe(true);
    expect(noteExists.exists('missing')).toBe(false);
    // The matching row's body is NULL; only its presence counts.
    expect(rankedNoteExists.exists(2)).toBe(true);
    expect(rankedNoteExists.exists(3)).toBe(false);
  });
});

describe('parseJsonColumn', () => {
  const tagsSchema = z.array(z.string());
  const source = { column: 'tags_json', owner: 'note a' };

  it('returns the parsed value when it matches the schema', () => {
    expect(parseJsonColumn(tagsSchema, '["red","blue"]', source)).toEqual(['red', 'blue']);
  });

  it('names the column and its row when the JSON does not parse', () => {
    expect(() => parseJsonColumn(tagsSchema, '["red"', source)).toThrow(
      /^Invalid tags_json stored for note a: /
    );
  });

  it('names the column, its row and the mismatch when the value does not match the schema', () => {
    expect(() => parseJsonColumn(tagsSchema, '["red", 3]', source)).toThrow(
      /Invalid tags_json stored for note a:[\s\S]*expected string/
    );
  });
});
