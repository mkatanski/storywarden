import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { abandonedStepEntry, stepEntryKinds } from './abandoned-step';

describe('stepEntryKinds', () => {
  it('lists the entries that begin, record, fail and abandon each step, as they are stored', () => {
    expect(stepEntryKinds('session_opening')).toEqual([
      'session_opening_started',
      'session_opening_completed',
      'session_opening_failed',
      'session_opening_abandoned'
    ]);
    expect(stepEntryKinds('session_wrap_up')).toEqual([
      'session_wrap_up_started',
      'session_wrap_up_completed',
      'session_wrap_up_failed',
      'session_wrap_up_abandoned'
    ]);
  });
});

describe('abandonedStepEntry', () => {
  it('closes a step whose newest entry is the one that began it, naming that entry', () => {
    expect(
      abandonedStepEntry('session_opening', { eventId: 4, kind: 'session_opening_started' })
    ).toEqual({
      kind: 'session_opening_abandoned',
      payload: {
        startedEventId: 4,
        message: expect.stringContaining('stopped before the opening was recorded or failed')
      }
    });
    expect(
      abandonedStepEntry('session_wrap_up', { eventId: 9, kind: 'session_wrap_up_started' })
    ).toEqual({
      kind: 'session_wrap_up_abandoned',
      payload: { startedEventId: 9, message: expect.stringContaining('the session stays open') }
    });
  });

  it('closes nothing when the step never began, or was recorded, failed or abandoned since', () => {
    expect(abandonedStepEntry('session_opening', null)).toBeNull();

    for (const kind of [
      'session_opening_completed',
      'session_opening_failed',
      'session_opening_abandoned'
    ]) {
      expect(abandonedStepEntry('session_opening', { eventId: 5, kind })).toBeNull();
    }

    expect(
      abandonedStepEntry('session_wrap_up', { eventId: 6, kind: 'session_wrap_up_completed' })
    ).toBeNull();
  });
});
