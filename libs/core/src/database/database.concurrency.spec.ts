import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { BUSY_TIMEOUT_MS, createDatabase, type GameDb } from './database';

// A second connection in another thread: it takes the write lock, reports it, holds it for
// `holdMs` and commits. better-sqlite3 blocks its thread while it waits for a lock, so the other
// connection has to live in another thread for the two to overlap.
const LOCK_HOLDER = `
const { parentPort, workerData } = require('node:worker_threads');
const Database = require(workerData.driver);
const db = new Database(workerData.file);
db.exec('BEGIN IMMEDIATE');
db.prepare("INSERT INTO notes (text) VALUES ('worker')").run();
parentPort.postMessage('locked');
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, workerData.holdMs);
db.exec('COMMIT');
db.close();
`;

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

/**
 * Starts the lock holder on `file` and resolves once it holds the write lock, with a promise of
 * the moment it has committed and closed. The promise sits in an object, because an async function
 * that returned it would wait for it.
 */
async function holdWriteLock(file: string, holdMs: number) {
  const worker = new Worker(LOCK_HOLDER, {
    eval: true,
    workerData: { driver: createRequire(import.meta.url).resolve('better-sqlite3'), file, holdMs }
  });
  const released = once(worker, 'exit');

  await once(worker, 'message');

  return { released };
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

  it("waits for another connection's write lock instead of failing", async () => {
    const { db, file } = await createNotesDatabase();
    const { released } = await holdWriteLock(file, 300);

    // While the other connection writes, this one still reads the last committed state.
    expect(db.prepare('SELECT text FROM notes').all()).toEqual([]);

    db.prepare("INSERT INTO notes (text) VALUES ('main')").run();
    await released;

    expect(db.prepare('SELECT text FROM notes ORDER BY rowid').all()).toEqual([
      { text: 'worker' },
      { text: 'main' }
    ]);
  });

  it('fails at once as locked without the busy timeout', async () => {
    const { db, file } = await createNotesDatabase();
    const { released } = await holdWriteLock(file, 300);

    db.exec('PRAGMA busy_timeout = 0');

    expect(() => db.prepare("INSERT INTO notes (text) VALUES ('main')").run()).toThrow(
      'database is locked'
    );
    await released;
  });
});
