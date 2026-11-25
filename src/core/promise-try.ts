/**
 * Runs `operation` immediately and returns its result as a promise. A synchronous throw becomes a
 * rejection instead of escaping to the caller.
 *
 * This is the contract of an `async` function without `await`, and of ES2025 `Promise.try`, which
 * Node 22 does not ship. Use it for functions that implement an async interface with synchronous
 * work, such as tool handlers backed by SQLite.
 */
export function promiseTry<T>(operation: () => T): Promise<T> {
  return new Promise<T>((resolve) => {
    resolve(operation());
  });
}
