import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';

/**
 * The turn that a change of the session's combat belongs to: its progression records name it as
 * their origin, so a change outside a turn is refused. The turn is read once, because reading it
 * may read the session's turn context file.
 */
export function requireTurn(session: SessionContext): TurnMetadata {
  const { turn } = session;

  if (!turn) {
    throw new Error('Cadence mutations require active turn metadata');
  }

  return turn;
}
