import type { TurnMetadata } from '@storywarden/shared/domain';
import { GmTurnError } from './gm-turn.error';

/**
 * A turn the GM began with the player's input. It ends when the GM completes it with the
 * narration that answers the input, or fails it.
 */
export type BegunTurn = {
  readonly kind: 'begun';
  readonly turn: TurnMetadata;
  readonly playerInput: string;
  readonly playerInputEventId: number;
};

/**
 * A turn a GM's tool call opened because no turn was in progress, as in the opening and the
 * wrap-up, so the call's events carry a turn. It has no player input and no narration; it ends when
 * the GM next begins a turn, begins, records or fails a step of the opening or wrap-up, or fails
 * the turn.
 */
export type ImplicitTurn = {
  readonly kind: 'implicit';
  readonly turn: TurnMetadata;
};

/** The turn in progress of a live session, which every event its tools append carries. */
export type ActiveTurn = BegunTurn | ImplicitTurn;

/** The begun turn that completing records the narration on; an implicit turn has no input. */
export function requireBegunTurn(active: ActiveTurn | undefined): BegunTurn {
  if (active?.kind !== 'begun') {
    throw GmTurnError.notBegun();
  }

  return active;
}

/**
 * The turn that failing ends, begun or implicit. With `expectedTurnId`, only that turn: a caller
 * that cleans up the turn it began never fails a turn that came after it.
 */
export function requireTurnInProgress(
  active: ActiveTurn | undefined,
  expectedTurnId?: string
): ActiveTurn {
  if (!active) {
    throw GmTurnError.noneInProgress();
  }

  if (expectedTurnId !== undefined && active.turn.turnId !== expectedTurnId) {
    throw GmTurnError.notInProgress(expectedTurnId);
  }

  return active;
}
