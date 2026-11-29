import { eq, sql } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { drizzleDatabaseOn } from '../testing/game-databases';
import { sqliteError } from '../testing/sqlite-errors';
import { createDatabase, type GameDb } from './database';
import { runStatement, selectExists, selectRow, selectRows } from './drizzle-queries';

const parents = sqliteTable('parents', { id: text('id').primaryKey() });
const notes = sqliteTable('notes', {
  id: text('id').primaryKey(),
  parentId: text('parent_id').notNull(),
  rank: integer('rank').notNull()
});

const noteRow = { label: 'note', row: z.object({ id: z.string(), rank: z.number().int() }) };

const openConnections: GameDb[] = [];

function openNotes() {
  const connection = createDatabase(':memory:');
  openConnections.push(connection);
  connection.exec(`
    CREATE TABLE parents (id TEXT PRIMARY KEY);
    CREATE TABLE notes (
      id TEXT PRIMARY KEY,
      parent_id TEXT NOT NULL REFERENCES parents(id),
      rank INTEGER NOT NULL
    );
    INSERT INTO parents VALUES ('p');
    INSERT INTO notes VALUES ('a', 'p', 1), ('b', 'p', 2);
  `);

  return { connection, db: drizzleDatabaseOn(connection).db };
}

afterEach(() => {
  for (const connection of openConnections.splice(0)) {
    connection.close();
  }
});

describe('Drizzle queries', () => {
  it('returns the parsed rows of a select, and one row or undefined', () => {
    const { db } = openNotes();
    const byId = (id: string) =>
      db.select({ id: notes.id, rank: notes.rank }).from(notes).where(eq(notes.id, id));

    expect(
      selectRows(
        db.select({ id: notes.id, rank: notes.rank }).from(notes).orderBy(notes.rank),
        noteRow
      )
    ).toEqual([
      { id: 'a', rank: 1 },
      { id: 'b', rank: 2 }
    ]);
    expect(selectRow(byId('b'), noteRow)).toEqual({ id: 'b', rank: 2 });
    expect(selectRow(byId('missing'), noteRow)).toBeUndefined();
    expect(selectExists(byId('a'))).toBe(true);
    expect(selectExists(byId('missing'))).toBe(false);
  });

  it('names the rows when one does not match its schema', () => {
    const { connection, db } = openNotes();

    connection.exec("UPDATE notes SET rank = 'high' WHERE id = 'a'");

    expect(() =>
      selectRows(db.select({ id: notes.id, rank: notes.rank }).from(notes), noteRow)
    ).toThrow(/^Unexpected note row read from the database:[\s\S]*rank/);
  });

  it("throws the driver's own error for a failed statement, not Drizzle's wrapper", () => {
    const { db } = openNotes();

    expect(() =>
      runStatement(db.insert(notes).values({ id: 'c', parentId: 'missing', rank: 3 }))
    ).toThrow(
      expect.objectContaining({
        message: 'FOREIGN KEY constraint failed',
        ...sqliteError('SQLITE_CONSTRAINT_FOREIGNKEY')
      })
    );
    expect(() => selectRows(db.select({ id: sql`missing_column` }).from(notes), noteRow)).toThrow(
      /^no such column: missing_column$/
    );
    expect(runStatement(db.insert(parents).values({ id: 'q' }))).toEqual({
      changes: 1,
      lastInsertRowid: 2
    });
  });
});
