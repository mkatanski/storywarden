/** Work that returns its result synchronously; a function that returns a promise does not fit. */
export type SyncWork<T> = () => T extends PromiseLike<unknown> ? never : T;

/**
 * Runs work in one transaction on the game database and returns its result; a nested run becomes
 * a savepoint, and a failure rolls back only the innermost level. The work must be synchronous:
 * the transaction commits when the work returns, so writes after an `await` would land outside it.
 * A run that is not nested takes the write lock when it begins, so work that reads before it writes
 * waits for another process's write instead of failing.
 */
export abstract class TransactionRunner {
  abstract run<T>(work: SyncWork<T>): T;
}
