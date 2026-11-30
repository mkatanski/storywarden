import { Command } from '@nestjs/cqrs';
import type { SessionContext, Visibility } from '@storywarden/shared/domain';

/**
 * An entry that records how the session ended, which `EndSessionCommand` logs in the session's log
 * in the transaction that closes it, and only when it closes it. It carries no turn: a session's
 * end belongs to none.
 */
export type SessionEndEntry = {
  readonly kind: string;
  readonly payload: unknown;
  readonly visibility: Visibility;
};

/**
 * End the session: close it if it is open, with `entry` logged in the same transaction, and answer
 * whether this command ended it. Ending a closed or missing session does nothing and answers false.
 */
export class EndSessionCommand extends Command<boolean> {
  constructor(
    readonly session: SessionContext,
    readonly entry?: SessionEndEntry
  ) {
    super();
  }
}
