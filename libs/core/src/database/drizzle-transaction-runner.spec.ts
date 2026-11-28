import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { afterEach, describe, expect, it } from 'vitest';
import { drizzleDatabaseOn } from '../testing/game-databases';
import { createDatabase, runInTransaction, type GameDb } from './database';
import { DrizzleTransactionRunner } from './drizzle-transaction-runner';
import type { SyncWork } from './transaction-runner';

const notes = sqliteTable('notes', { text: text('text').notNull() });

const openConnections: GameDb[] = [];

function openNotes() {
  const connection = createDatabase(':memory:');
  openConnections.push(connection);
  connection.exec('CREATE TABLE notes (text TEXT NOT NULL)');

  const { db } = drizzleDatabaseOn(connection);
  const transactions = new DrizzleTransactionRunner(drizzleDatabaseOn(connection));

  return {
    connection,
    transactions,
    /** Adds a note through Drizzle. */
    add(note: string) {
      db.insert(notes).values({ text: note }).run();
    },
    /** Adds a note with raw SQL, as the repositories not yet on Drizzle do. */
    addRaw(note: string) {
      connection.prepare('INSERT INTO notes (text) VALUES (?)').run(note);
    },
    list() {
      return db
        .select()
        .from(notes)
        .all()
        .map((row) => row.text);
    }
  };
}

afterEach(() => {
  for (const connection of openConnections.splice(0)) {
    connection.close();
  }
});

describe('DrizzleTransactionRunner', () => {
  it('commits the work and returns its result', () => {
    const store = openNotes();

    const result = store.transactions.run(() => {
      store.add('kept');
      store.addRaw('kept too');
      return 'done';
    });

    expect(result).toBe('done');
    expect(store.list()).toEqual(['kept', 'kept too']);
  });

  it('rolls back Drizzle writes and raw SQL alike when the work throws', () => {
    const store = openNotes();

    expect(() =>
      store.transactions.run(() => {
        store.add('lost');
        store.addRaw('lost too');
        throw new Error('work failed');
      })
    ).toThrow('work failed');
    expect(store.list()).toEqual([]);
  });

  it('rolls back only the inner run when a nested run throws, and commits the outer one', () => {
    const store = openNotes();

    store.transactions.run(() => {
      store.add('outer');

      expect(() =>
        store.transactions.run(() => {
          store.add('inner');
          throw new Error('inner failed');
        })
      ).toThrow('inner failed');

      store.add('after the inner run');
    });

    expect(store.list()).toEqual(['outer', 'after the inner run']);
  });

  it('joins a transaction a repository opened with runInTransaction, as a savepoint', () => {
    const store = openNotes();

    expect(() =>
      runInTransaction(store.connection, () => {
        store.addRaw('outer');
        store.transactions.run(() => {
          store.add('inner');
        });
        throw new Error('outer failed');
      })
    ).toThrow('outer failed');
    expect(store.list()).toEqual([]);
  });

  it('rolls back work forced through a cast that returns a promise', () => {
    const store = openNotes();
    const asyncWork = (() => Promise.resolve(1)) as unknown as SyncWork<number>;

    expect(() =>
      store.transactions.run(() => {
        store.add('before the await');
        return asyncWork();
      })
    ).toThrow('Transaction work must be synchronous');
    expect(store.list()).toEqual([]);
  });
});
