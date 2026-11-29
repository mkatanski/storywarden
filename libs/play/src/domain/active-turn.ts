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
 * A turn a tool call opened because no turn was in progress in a session an external GM drives, so
 * the call's events carry a turn. It has no player input and no narration; it ends when the GM next
 * begins a turn, narrates the opening or wraps the session up, or fails it.
 */
export type ImplicitTurn = {
  readonly kind: 'implicit';
  readonly turn: TurnMetadata;
};

/** The turn in progress of a live session, which every event its tools append carries. */
export type ActiveTurn = BegunTurn | ImplicitTurn;

/**
 * The implicit turn that a step outside any turn ends before it runs: beginning a turn, or the
 * session's opening or wrap-up. A begun turn in progress refuses the step, because the GM must
 * complete or fail it first.
 */
export function implicitTurnToEnd(active: ActiveTurn | undefined): ImplicitTurn | undefined {
  if (active?.kind === 'begun') {
    throw GmTurnError.inProgress(active.turn.turnId);
  }

  return active;
}

/** The begun turn that completing records the narration on; an implicit turn has no input. */
export function requireBegunTurn(active: ActiveTurn | undefined): BegunTurn {
  if (active?.kind !== 'begun') {
    throw GmTurnError.notBegun();
  }

  return active;
}

/** The turn that failing ends, begun or implicit. */
export function requireTurnInProgress(active: ActiveTurn | undefined): ActiveTurn {
  if (!active) {
    throw GmTurnError.noneInProgress();
  }

  return active;
}
