import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, runInTransaction, type GameDb } from './database';

const notes = sqliteTable('notes', { text: text('text').notNull() });

const openConnections: GameDb[] = [];
const tempDirs: string[] = [];

function openNotesDb() {
  const db = createDatabase(':memory:');
  openConnections.push(db);

  db.exec('CREATE TABLE notes (text TEXT NOT NULL)');

  return db;
}

/** Two connections to one new database file, the second one failing at once on a lock. */
function openTwoConnections() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storywarden-transactions-'));
  tempDirs.push(dir);

  const file = path.join(dir, 'game.sqlite');
  const db = createDatabase(file);
  const other = createDatabase(file);
  openConnections.push(db, other);
  other.exec('PRAGMA busy_timeout = 0');

  return { db, other };
}

function listNotes(db: GameDb) {
  return db.prepare('SELECT text FROM notes').all();
}

afterEach(() => {
  for (const db of openConnections.splice(0)) {
    db.close();
  }

  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('runInTransaction', () => {
  it('commits the work and returns its result', () => {
    const db = openNotesDb();

    const result = runInTransaction(db, () => {
      db.prepare('INSERT INTO notes (text) VALUES (?)').run('kept');

      return 'done';
    });

    expect(result).toBe('done');
    expect(listNotes(db)).toEqual([{ text: 'kept' }]);
    expect(db.isTransaction).toBe(false);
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
    expect(db.isTransaction).toBe(false);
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

      runInTransaction(db, () => {
        db.prepare('INSERT INTO notes (text) VALUES (?)').run('second inner');
      });
    });

    expect(listNotes(db)).toEqual([{ text: 'outer' }, { text: 'second inner' }]);
  });

  it('rolls back and rethrows when the commit fails', () => {
    const db = openNotesDb();

    db.exec(`
      CREATE TABLE parents (id TEXT PRIMARY KEY);
      CREATE TABLE children (
        parent_id TEXT REFERENCES parents (id) DEFERRABLE INITIALLY DEFERRED
      );
    `);

    // A deferred foreign key is checked only when the transaction commits.
    expect(() => {
      runInTransaction(db, () => {
        db.prepare('INSERT INTO children (parent_id) VALUES (?)').run('missing');
      });
    }).toThrow('FOREIGN KEY constraint failed');
    expect(db.isTransaction).toBe(false);
    expect(db.prepare('SELECT parent_id FROM children').all()).toEqual([]);
  });

  it('rolls back and fails when the work returns a Drizzle query it did not run', () => {
    const db = openNotesDb();
    const client = drizzle({ client: db });

    // A Drizzle query is a thenable: awaiting it later would run the insert outside the
    // transaction, after an empty commit.
    expect(() =>
      runInTransaction(
        db,
        // @ts-expect-error: work that returns a thenable does not compile.
        () => client.insert(notes).values({ text: 'lost' })
      )
    ).toThrow(
      'Transaction work must be synchronous: it returned a promise, or a query it did not run'
    );
    expect(db.isTransaction).toBe(false);
    expect(listNotes(db)).toEqual([]);
  });

  it('runs on the connection under a Drizzle client, so raw SQL and Drizzle share the transaction', () => {
    const db = openNotesDb();

    expect(() =>
      runInTransaction(drizzle({ client: db }), () => {
        db.prepare('INSERT INTO notes (text) VALUES (?)').run('lost');
        expect(db.isTransaction).toBe(true);
        throw new Error('work failed');
      })
    ).toThrow('work failed');
    expect(listNotes(db)).toEqual([]);
  });

  it('takes the write lock at the first write by default, and when it begins if immediate', () => {
    const { db, other } = openTwoConnections();

    runInTransaction(db, () => {
      other.exec('BEGIN IMMEDIATE');
      other.exec('COMMIT');
    });
    runInTransaction(
      db,
      () => {
        expect(() => {
          other.exec('BEGIN IMMEDIATE');
        }).toThrow('database is locked');
      },
      'immediate'
    );
  });
});
