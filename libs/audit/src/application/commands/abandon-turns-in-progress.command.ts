import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { AbandonedTurn } from '../../domain/turn.types';

/** The entry an abandoned turn logs in itself, for the owner's audit. */
export const TURN_ABANDONED = 'turn_abandoned';

/**
 * Abandon every turn of the session still in progress, which no GM will complete or fail any more
 * because the process that ran it stopped: each fails, with the player input it logged, and logs
 * `turn_abandoned` in itself with the reason, for `/audit` and `/explain-turn`. Answers the turns
 * it abandoned. Play dispatches it when a session first opens in a process.
 */
export class AbandonTurnsInProgressCommand extends Command<AbandonedTurn[]> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
