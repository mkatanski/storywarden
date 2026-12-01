import { describe, expect, it } from 'vitest';
import { TurnEndedError } from './turn-ended.error';
import { assertTurnTakesWrites, type TurnWriteTarget } from './turn-writes';
import type { TurnStatus } from './turn.types';

/** Turn `turn-1` of session `session-1`, with the statuses given. */
function target(status: TurnStatus, sessionStatus: 'open' | 'closed'): TurnWriteTarget {
  return { turnId: 'turn-1', status, sessionId: 'session-1', sessionStatus };
}

/** The refusal of a write into `turnTarget`; fails the spec unless it is a `TurnEndedError`. */
function refusalOf(turnTarget: TurnWriteTarget, settlesFailedTurn: boolean): TurnEndedError {
  try {
    assertTurnTakesWrites(turnTarget, settlesFailedTurn);
  } catch (error) {
    if (error instanceof TurnEndedError) {
      return error;
    }
  }

  throw new Error('Expected the write to be refused with a TurnEndedError');
}

describe('assertTurnTakesWrites', () => {
  it('takes a write into a turn in progress of a session that is open', () => {
    expect(() => {
      assertTurnTakesWrites(target('in_progress', 'open'), false);
    }).not.toThrow();
  });

  it('refuses a write into a completed turn, and tells the GM to begin a new turn', () => {
    expect(refusalOf(target('completed', 'open'), false)).toMatchObject({
      reason: 'turn_completed',
      message:
        'Turn turn-1 has already completed, so nothing more can be recorded in it, and this ' +
        'change was not saved. Begin a new turn, then make the change again.'
    });
  });

  it('refuses a write into a failed turn, says it may have been abandoned, and tells the GM to begin a new turn', () => {
    expect(refusalOf(target('failed', 'open'), false)).toMatchObject({
      reason: 'turn_failed',
      message:
        'Turn turn-1 has already failed, so nothing more can be recorded in it, and this change ' +
        'was not saved. It may have been abandoned because the session was opened somewhere ' +
        'else. Begin a new turn, then make the change again.'
    });
  });

  it.each<TurnStatus>(['in_progress', 'completed', 'failed'])(
    'refuses a write into a turn %s whose session has ended, and tells the GM to open the next session',
    (status) => {
      expect(refusalOf(target(status, 'closed'), false)).toMatchObject({
        reason: 'session_ended',
        message:
          'Session session-1 has ended, so nothing more can be recorded in its turn turn-1, and ' +
          "this change was not saved. Open the campaign's next session to keep playing."
      });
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
      expect(refusalOf(target('completed', sessionStatus), true).reason).toBe('turn_completed');
    }
  );
});
