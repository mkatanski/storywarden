import { describe, expect, it } from 'vitest';
import { TurnEndedError } from './turn-ended.error';
import { assertTurnTakesWrites, type TurnWriteTarget } from './turn-writes';
import type { TurnStatus } from './turn.types';

/** Turn `turn-1` of session `session-1`, with the statuses given. */
function target(status: TurnStatus, sessionStatus: 'open' | 'closed'): TurnWriteTarget {
  return { turnId: 'turn-1', status, sessionId: 'session-1', sessionStatus };
}

describe('assertTurnTakesWrites', () => {
  it('takes a write into a turn in progress of a session that is open', () => {
    expect(() => {
      assertTurnTakesWrites(target('in_progress', 'open'), false);
    }).not.toThrow();
  });

  it.each<TurnStatus>(['completed', 'failed'])(
    'refuses a write into a turn that has %s, and tells the GM to begin a new turn',
    (status) => {
      const write = () => {
        assertTurnTakesWrites(target(status, 'open'), false);
      };

      expect(write).toThrow(TurnEndedError);
      expect(write).toThrow(
        `Turn turn-1 has already ${status}, so nothing more can be recorded in it, and this ` +
          'change was not saved. The session may have been opened somewhere else since. Begin a ' +
          'new turn, then make the change again.'
      );
    }
  );

  it.each<TurnStatus>(['in_progress', 'failed'])(
    'refuses a write into a turn %s whose session has ended, and tells the GM to open the next session',
    (status) => {
      const write = () => {
        assertTurnTakesWrites(target(status, 'closed'), false);
      };

      expect(write).toThrow(TurnEndedError);
      expect(write).toThrow(
        'Session session-1 has ended, so nothing more can be recorded in its turn turn-1, and ' +
          "this change was not saved. Open the campaign's next session to keep playing."
      );
    }
  );

  it.each([
    ['in_progress', 'open'],
    ['failed', 'open'],
    ['in_progress', 'closed'],
    ['failed', 'closed']
  ] as const)(
    'takes a write that settles a failed turn into a turn %s of a session %s',
    (status, sessionStatus) => {
      expect(() => {
        assertTurnTakesWrites(target(status, sessionStatus), true);
      }).not.toThrow();
    }
  );

  it.each(['open', 'closed'] as const)(
    'refuses a write that settles a failed turn into a completed turn of a session %s',
    (sessionStatus) => {
      expect(() => {
        assertTurnTakesWrites(target('completed', sessionStatus), true);
      }).toThrow('Turn turn-1 has already completed');
    }
  );
});
