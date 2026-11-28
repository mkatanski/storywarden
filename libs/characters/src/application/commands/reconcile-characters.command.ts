import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * Repair the stale derived state of every character in the session's campaign and reconcile its
 * runtime state, logging each reconciliation that changed something: the step that opens a session.
 */
export class ReconcileCharactersCommand extends Command<void> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
