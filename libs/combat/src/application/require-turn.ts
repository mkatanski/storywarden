import type { TurnMetadata } from '@storywarden/shared/domain';

/**
 * The turn that a change of a session's combat belongs to: its progression records name it as
 * their origin, so a change outside a turn is refused, in words that tell the GM what to do. The
 * GM's tools never meet the refusal: each of their calls that writes runs in a turn, begun or
 * implicit. The caller reads `session.turn` once for the whole write and passes it here, so every
 * row of the write names the same turn.
 */
export function requireTurn(turn: TurnMetadata | undefined): TurnMetadata {
  if (!turn) {
    throw new Error(
      'Combat can only change during a turn, and no turn is in progress. Begin a turn, then make the change again.'
    );
  }

  return turn;
}
