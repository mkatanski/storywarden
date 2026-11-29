import type { TurnMetadata } from '@storywarden/shared/domain';

/**
 * The turn that a change of a session's combat belongs to: its progression records name it as
 * their origin, so a change outside a turn is refused. The caller reads `session.turn` once for
 * the whole write and passes it here, because reading it may read the session's turn context file.
 */
export function requireTurn(turn: TurnMetadata | undefined): TurnMetadata {
  if (!turn) {
    throw new Error('Cadence mutations require active turn metadata');
  }

  return turn;
}
