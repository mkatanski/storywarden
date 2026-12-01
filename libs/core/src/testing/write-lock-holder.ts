import { once } from 'node:events';
import { Worker } from 'node:worker_threads';

// A second connection in another thread, as another process on the same file: it takes the write
// lock, runs its statement, reports it, and holds the lock until the main thread signals, then for
// `holdAfterSignalMs` more, and commits. node:sqlite blocks its thread while it waits for a lock,
// so the other connection has to live in another thread for the two to overlap, and the signal is
// a shared flag rather than a message.
const LOCK_HOLDER = `
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(workerData.file);
const signal = new Int32Array(workerData.signal);
db.exec('BEGIN IMMEDIATE');
db.prepare(workerData.sql).run(...workerData.params);
parentPort.postMessage('locked');
Atomics.wait(signal, 0, 0);
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, workerData.holdAfterSignalMs);
db.exec('COMMIT');
db.close();
`;

/** The write the other connection makes while it holds the lock, and how long it holds it. */
export type HeldWrite = {
  /** One statement, run inside the lock holder's transaction. */
  readonly sql: string;
  readonly params?: readonly (string | number | null)[];
  /** How long the holder keeps the lock after `signal()`, before it commits. */
  readonly holdAfterSignalMs: number;
};

/** The other connection, holding the write lock: `signal()` lets it commit, `released` once it has. */
export type WriteLockHolder = {
  signal(): void;
  readonly released: Promise<unknown[]>;
};

/**
 * Starts another connection to the database `file` in a worker thread, and resolves once it ran
 * `write.sql` and holds the write lock. `signal()` lets it go on: it holds the lock
 * `holdAfterSignalMs` more and commits; `released` settles once it has committed and closed. Both
 * sit in an object, because an async function that returned the promise would wait for it.
 */
export async function holdWriteLock(file: string, write: HeldWrite): Promise<WriteLockHolder> {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(LOCK_HOLDER, {
    eval: true,
    workerData: {
      file,
      sql: write.sql,
      params: write.params ?? [],
      holdAfterSignalMs: write.holdAfterSignalMs,
      signal: signal.buffer
    }
  });
  const released = once(worker, 'exit');

  await once(worker, 'message');

  return {
    signal() {
      Atomics.store(signal, 0, 1);
      Atomics.notify(signal, 0);
    },
    released
  };
}
