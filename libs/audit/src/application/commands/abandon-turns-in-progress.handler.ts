import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import type { AbandonedTurn, TurnRecord } from '../../domain/turn.types';
import { EventLogRepository } from '../ports/event-log.repository';
import { TurnRepository } from '../ports/turn.repository';
import { AbandonTurnsInProgressCommand, TURN_ABANDONED } from './abandon-turns-in-progress.command';

/** The entry a begun turn logs the player's input in, which the turn links when it ends. */
const PLAYER_INPUT = 'player_input';

/** Why an abandoned turn failed, as its `turn_abandoned` entry tells the owner. */
const ABANDONED_MESSAGE =
  'The process that ran the turn stopped before the turn was completed or failed, so it was ' +
  'closed when its session was opened again.';

/**
 * Abandons the session's turns in progress in one transaction: each fails, linking the
 * `player_input` it logged, if it was begun with one, and logs `turn_abandoned` in itself, with
 * the turn's sequence and the reason, and visibility `owner_audit`. A turn keeps the GM response it
 * recorded.
 */
@CommandHandler(AbandonTurnsInProgressCommand)
export class AbandonTurnsInProgressHandler implements ICommandHandler<AbandonTurnsInProgressCommand> {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly turns: TurnRepository,
    private readonly eventLog: EventLogRepository
  ) {}

  execute({ session }: AbandonTurnsInProgressCommand): Promise<AbandonedTurn[]> {
    const { sessionId } = session;

    return promiseTry(() =>
      this.transactions.run(() =>
        this.turns.listInProgress(sessionId).map((turn) => this.abandon(sessionId, turn))
      )
    );
  }

  private abandon(
    sessionId: string,
    { id, sequence, policyVersionId, gmResponseEventId }: TurnRecord
  ): AbandonedTurn {
    const playerInput = this.eventLog.findLatest(sessionId, { kinds: [PLAYER_INPUT], turnId: id });

    this.turns.fail({ id, playerInputEventId: playerInput?.eventId ?? null });
    // The turn has just failed, and its session may have ended since the earlier process left it.
    this.eventLog.append(
      sessionId,
      TURN_ABANDONED,
      { sequence, message: ABANDONED_MESSAGE },
      { visibility: 'owner_audit', turn: { turnId: id, policyVersionId }, settlesFailedTurn: true }
    );

    return { id, gmResponseEventId };
  }
}
