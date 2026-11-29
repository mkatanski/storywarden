import { describe, expect, it } from 'vitest';
import type { BegunTurn, ImplicitTurn } from './active-turn';
import type { LifecycleStep } from './lifecycle-step';
import { SessionEndedError } from './session-ended.error';
import { assertSessionOpen, implicitTurnToEnd, stepToEnd } from './session-progress';

const begun: BegunTurn = {
  kind: 'begun',
  turn: { turnId: 'turn-1', policyVersionId: 1 },
  playerInput: 'I listen.',
  playerInputEventId: 7
};
const implicit: ImplicitTurn = { kind: 'implicit', turn: { turnId: 'turn-2', policyVersionId: 1 } };
const opening: LifecycleStep = { kind: 'session_opening', openingKind: 'resume' };
const wrapUp: LifecycleStep = { kind: 'session_wrap_up' };

describe('implicitTurnToEnd', () => {
  it('hands back the implicit turn that beginning a turn or a step ends, or none', () => {
    expect(implicitTurnToEnd({ turn: implicit, step: undefined })).toBe(implicit);
    expect(implicitTurnToEnd({ turn: undefined, step: undefined })).toBeUndefined();
  });

  it('refuses while a begun turn or a begun step is in progress', () => {
    expect(() => implicitTurnToEnd({ turn: begun, step: undefined })).toThrow(
      'Turn turn-1 is still in progress: complete or fail it first'
    );
    expect(() => implicitTurnToEnd({ turn: implicit, step: opening })).toThrow(
      "The session's opening is in progress: record or fail it first"
    );
    expect(() => implicitTurnToEnd({ turn: undefined, step: wrapUp })).toThrow(
      "The session's wrap-up is in progress: record or fail it first"
    );
  });
});

describe('stepToEnd', () => {
  it('hands back the begun step of the kind asked, and the implicit turn to end first', () => {
    expect(stepToEnd({ turn: implicit, step: opening }, 'session_opening')).toEqual({
      step: opening,
      implicitTurn: implicit
    });
    expect(stepToEnd({ turn: undefined, step: wrapUp }, 'session_wrap_up')).toEqual({
      step: wrapUp,
      implicitTurn: undefined
    });
  });

  it('refuses a step of another kind, no step, and a begun turn', () => {
    expect(() => stepToEnd({ turn: undefined, step: wrapUp }, 'session_opening')).toThrow(
      "The session's opening was not begun: begin it first"
    );
    expect(() => stepToEnd({ turn: implicit, step: undefined }, 'session_wrap_up')).toThrow(
      "The session's wrap-up was not begun: begin it first"
    );
    expect(() => stepToEnd({ turn: begun, step: undefined }, 'session_opening')).toThrow(
      'Turn turn-1 is still in progress: complete or fail it first'
    );
  });
});

describe('assertSessionOpen', () => {
  it('refuses a session that ended', () => {
    expect(() => {
      assertSessionOpen('open', 'session-1');
    }).not.toThrow();
    expect(() => {
      assertSessionOpen('closed', 'session-1');
    }).toThrow('Session session-1 has ended');
    expect(() => {
      assertSessionOpen('closed', 'session-1');
    }).toThrow(SessionEndedError);
  });
});
