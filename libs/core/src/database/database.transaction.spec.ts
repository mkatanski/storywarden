import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createDatabase, runInTransaction, type GameDb } from './database';

function openNotesDb() {
  const db = createDatabase(':memory:');

  db.exec('CREATE TABLE notes (text TEXT NOT NULL)');

  return db;
}

function listNotes(db: GameDb) {
  return db.prepare('SELECT text FROM notes').all();
}

describe('runInTransaction', () => {
  it('commits the work and returns its result', () => {
    const db = openNotesDb();

    const result = runInTransaction(db, () => {
      db.prepare('INSERT INTO notes (text) VALUES (?)').run('kept');

      return 'done';
    });

    expect(result).toBe('done');
    expect(listNotes(db)).toEqual([{ text: 'kept' }]);
  });

  it('rolls the work back when it throws', () => {
    const db = openNotesDb();

    expect(() =>
      runInTransaction(db, () => {
        db.prepare('INSERT INTO notes (text) VALUES (?)').run('lost');
        throw new Error('work failed');
      })
    ).toThrow('work failed');
    expect(listNotes(db)).toEqual([]);
  });

  it('rolls back only the inner work when a nested call throws', () => {
    const db = openNotesDb();

    runInTransaction(db, () => {
      db.prepare('INSERT INTO notes (text) VALUES (?)').run('outer');

      expect(() =>
        runInTransaction(db, () => {
          db.prepare('INSERT INTO notes (text) VALUES (?)').run('inner');
          throw new Error('inner failed');
        })
      ).toThrow('inner failed');
    });

    expect(listNotes(db)).toEqual([{ text: 'outer' }]);
  });

  it('runs on the connection under a Drizzle client, so raw SQL and Drizzle share the transaction', () => {
    const db = openNotesDb();

    expect(() =>
      runInTransaction(drizzle({ client: db }), () => {
        db.prepare('INSERT INTO notes (text) VALUES (?)').run('lost');
        expect(db.inTransaction).toBe(true);
        throw new Error('work failed');
      })
    ).toThrow('work failed');
    expect(listNotes(db)).toEqual([]);
  });
});
