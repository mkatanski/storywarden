import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createDatabase } from '../../src/db/database.js';
import { prepareRowQuery } from '../../src/db/row-query.js';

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
