import type { TransactionRunner } from '@storywarden/core/database';

/** Runs a character write and its audit events in one transaction, so a failed append rolls back. */
export function commitCharacterReconciliation<
  T extends { characterId: string; reconciliation: unknown }
>(transaction: TransactionRunner, work: () => T, appendEvents: (result: T) => void) {
  return transaction(() => {
    const result = work();
    appendEvents(result);
    return result;
  });
}
