import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { drizzleDatabaseOn } from '../testing/game-databases';
import { transactionRunnerOn } from '../testing/transaction-runners';
import { holdWriteLock } from '../testing/write-lock-holder';
import { BUSY_TIMEOUT_MS, createDatabase, runInTransaction, type GameDb } from './database';

const tempDirs: string[] = [];
const openConnections: GameDb[] = [];

async function createNotesDatabase() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-database-'));
  tempDirs.push(dir);

  const file = path.join(dir, 'game.sqlite');
  const db = createDatabase(file);
  openConnections.push(db);
  db.exec('CREATE TABLE notes (text TEXT NOT NULL)');

  return { db, file };
}

/** Another connection that adds the note `worker` and holds the write lock (`holdWriteLock`). */
function holdLockAddingNote(file: string, holdAfterSignalMs: number) {
  return holdWriteLock(file, {
    sql: "INSERT INTO notes (text) VALUES ('worker')",
    holdAfterSignalMs
  });
}

function readPragma(db: GameDb, pragma: string) {
  return db.prepare(`PRAGMA ${pragma}`).get();
}

afterEach(async () => {
  for (const db of openConnections.splice(0)) {
    db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createDatabase', () => {
  it('opens a file database with write-ahead logging, a busy timeout and foreign keys', async () => {
    const { db } = await createNotesDatabase();

    expect(readPragma(db, 'journal_mode')).toEqual({ journal_mode: 'wal' });
    expect(readPragma(db, 'busy_timeout')).toEqual({ timeout: BUSY_TIMEOUT_MS });
    expect(readPragma(db, 'foreign_keys')).toEqual({ foreign_keys: 1 });
  });

  it('keeps the journal of an in-memory database in memory', () => {
    const db = createDatabase(':memory:');
    openConnections.push(db);

    expect(readPragma(db, 'journal_mode')).toEqual({ journal_mode: 'memory' });
  });

  it("reads while another connection writes, and waits for that connection's write lock", async () => {
    const { db, file } = await createNotesDatabase();
    const lock = await holdLockAddingNote(file, 100);

    // The reader is not blocked, and sees only what was committed.
    expect(db.prepare('SELECT text FROM notes').all()).toEqual([]);

    // The holder keeps the lock for 100 ms after this signal, while the insert below waits for it.
    lock.signal();
    db.prepare("INSERT INTO notes (text) VALUES ('main')").run();
    await lock.released;

    expect(db.prepare('SELECT text FROM notes ORDER BY rowid').all()).toEqual([
      { text: 'worker' },
      { text: 'main' }
    ]);
  });

  it('fails at once as locked without the busy timeout', async () => {
    const { db, file } = await createNotesDatabase();
    const lock = await holdLockAddingNote(file, 0);

    db.exec('PRAGMA busy_timeout = 0');

    try {
      expect(() => db.prepare("INSERT INTO notes (text) VALUES ('main')").run()).toThrow(
        'database is locked'
      );
    } finally {
      lock.signal();
    }
    await lock.released;
  });
});

// The TUI and the MCP server can write one file. A command, or a repository on its own, reads and
// then writes in one transaction; these show why a transaction begins immediate unless asked not to.
describe('a transaction that reads before it writes, while another connection holds the write lock', () => {
  /** Reads the notes, runs `between`, then adds a note, and returns what it read. */
  function readThenWrite(db: GameDb, between: () => void = () => undefined) {
    const read = db.prepare('SELECT text FROM notes ORDER BY rowid').all();
    between();
    db.prepare("INSERT INTO notes (text) VALUES ('main')").run();

    return read;
  }

  it.each([
    [
      "the transaction runner's",
      (db: GameDb) => transactionRunnerOn(db).run(() => readThenWrite(db))
    ],
    [
      // As a repository runs its own transaction: on its Drizzle client, with the default behaviour.
      "a repository's own",
      (db: GameDb) => runInTransaction(drizzleDatabaseOn(db).db, () => readThenWrite(db))
    ]
  ])(
    'waits for the lock in %s transaction, which begins immediate, and reads what the other committed',
    async (_name, readThenWriteIn) => {
      const { db, file } = await createNotesDatabase();
      const lock = await holdLockAddingNote(file, 100);

      // The holder commits 100 ms after this signal, while BEGIN IMMEDIATE waits for its lock.
      lock.signal();
      const read = readThenWriteIn(db);
      await lock.released;

      expect(read).toEqual([{ text: 'worker' }]);
      expect(db.prepare('SELECT text FROM notes ORDER BY rowid').all()).toEqual([
        { text: 'worker' },
        { text: 'main' }
      ]);
    }
  );

  it('fails at once at its first write when it began deferred and read before the other committed', async () => {
    const { db, file } = await createNotesDatabase();
    const lock = await holdLockAddingNote(file, 100);

    // The read takes a snapshot without the holder's row. The holder commits after the signal,
    // which outdates that snapshot, and SQLite refuses the write without waiting the busy timeout.
    expect(() =>
      runInTransaction(
        db,
        () =>
          readThenWrite(db, () => {
            lock.signal();
          }),
        'deferred'
      )
    ).toThrow('database is locked');
    await lock.released;

    expect(db.isTransaction).toBe(false);
    expect(db.prepare('SELECT text FROM notes ORDER BY rowid').all()).toEqual([{ text: 'worker' }]);
  });
});
