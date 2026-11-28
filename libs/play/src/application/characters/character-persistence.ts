import type { SyncWork, TransactionRunner } from '@storywarden/core/database';

/** Runs a character write and its audit events in one transaction, so a failed append rolls back. */
export function commitCharacterReconciliation<
  T extends { characterId: string; reconciliation: unknown }
>(transaction: TransactionRunner, work: SyncWork<T>, appendEvents: (result: T) => void) {
  return transaction.run<T>(() => {
    const result = work();
    appendEvents(result);
    return result;
  });
}
