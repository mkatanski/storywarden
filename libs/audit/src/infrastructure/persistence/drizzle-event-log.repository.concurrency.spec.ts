import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { afterEach, describe, it } from 'vitest';
import { createDatabase, runMigrations, type GameDb } from '@storywarden/core/database';
import { drizzleDatabaseOn, seedCampaign, seedSession } from '@storywarden/core/testing';
import { expect } from '@storywarden/shared/testing';
import { DrizzleEventLogRepository } from './drizzle-event-log.repository';
import { DrizzleTurnRepository } from './drizzle-turn.repository';

// Another process on the same file, in another thread: it takes the write lock, runs `sql` with
// `id`, reports it, and holds the lock until the main thread signals, then 100 ms more, and
// commits. node:sqlite blocks its thread while it waits for a lock, so the other connection has to
// live in another thread for the two to overlap.
const OTHER_PROCESS = `
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(workerData.file);
const signal = new Int32Array(workerData.signal);
db.exec('BEGIN IMMEDIATE');
db.prepare(workerData.sql).run(workerData.id);
parentPort.postMessage('locked');
Atomics.wait(signal, 0, 0);
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
db.exec('COMMIT');
db.close();
`;

const tempDirs: string[] = [];
const openConnections: GameDb[] = [];

/** A file database with a session and its turn in progress. */
async function openSessionInFile() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-event-log-'));
  tempDirs.push(dir);
  const file = path.join(dir, 'game.sqlite');
  const db = createDatabase(file);
  openConnections.push(db);
  runMigrations(db);
  const database = drizzleDatabaseOn(db);
  const sessionId = seedSession(db, { campaignId: seedCampaign(db), title: 'Session 1' });
  const turn = new DrizzleTurnRepository(database).start({ sessionId, policyVersionId: 1 });

  return { file, events: new DrizzleEventLogRepository(database), sessionId, turnId: turn.id };
}

/**
 * Starts the other process on `file`, and resolves once it ran `sql` and holds the write lock.
 * `signal()` lets it commit; `committed` settles once it has. Both sit in an object, because an
 * async function that returned the promise would wait for it.
 */
async function writeInOtherProcess(file: string, sql: string, id: string) {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(OTHER_PROCESS, {
    eval: true,
    workerData: { file, sql, id, signal: signal.buffer }
  });
  const committed = once(worker, 'exit');

  await once(worker, 'message');

  return {
    signal() {
      Atomics.store(signal, 0, 1);
      Atomics.notify(signal, 0);
    },
    committed
  };
}

afterEach(async () => {
  for (const db of openConnections.splice(0)) {
    db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

// Outside a handler's transaction the append still checks and inserts in one transaction of its
// own, which begins immediate: it waits for the other process's write, then sees what it committed.
// A check outside that transaction would read the turn still in progress, and the insert would then
// land in a turn or a session that had ended.
/** The ids of the session and its turn, which the other process's write and the refusal name. */
type Ids = { sessionId: string; turnId: string };

describe('DrizzleEventLogRepository against another process', () => {
  it.each([
    {
      change: 'fails the turn',
      sql: "UPDATE turns SET status = 'failed' WHERE id = ?",
      idOf: ({ turnId }: Ids) => turnId,
      refusal: ({ turnId }: Ids) => `Turn ${turnId} has already failed`
    },
    {
      change: 'ends the session',
      sql: "UPDATE sessions SET status = 'closed' WHERE id = ?",
      idOf: ({ sessionId }: Ids) => sessionId,
      refusal: ({ sessionId }: Ids) => `Session ${sessionId} has ended`
    }
  ])(
    'refuses an event when the other process $change while the append waits, and appends nothing',
    async ({ sql, idOf, refusal }) => {
      const { file, events, sessionId, turnId } = await openSessionInFile();
      const ids = { sessionId, turnId };
      const other = await writeInOtherProcess(file, sql, idOf(ids));

      // The other process commits 100 ms after this signal, while the append waits for its lock.
      other.signal();
      expect(() =>
        events.append(
          sessionId,
          'gm_roll',
          { total: 18 },
          { visibility: 'gm_hidden', turn: { turnId, policyVersionId: 1 } }
        )
      ).toThrow(refusal(ids));
      await other.committed;

      expect(events.listRecent(sessionId)).toEqual([]);
    }
  );
});
