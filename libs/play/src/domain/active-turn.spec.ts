import { describe, expect, it } from 'vitest';
import {
  implicitTurnToEnd,
  requireBegunTurn,
  requireTurnInProgress,
  type BegunTurn,
  type ImplicitTurn
} from './active-turn';

const begun: BegunTurn = {
  kind: 'begun',
  turn: { turnId: 'turn-1', policyVersionId: 1 },
  playerInput: 'I listen.',
  playerInputEventId: 7
};
const implicit: ImplicitTurn = { kind: 'implicit', turn: { turnId: 'turn-2', policyVersionId: 1 } };

describe('implicitTurnToEnd', () => {
  it('hands back the implicit turn a step outside any turn ends, or none', () => {
    expect(implicitTurnToEnd(implicit)).toBe(implicit);
    expect(implicitTurnToEnd(undefined)).toBeUndefined();
  });

  it('refuses while a begun turn is in progress', () => {
    expect(() => implicitTurnToEnd(begun)).toThrow(
      'Turn turn-1 is still in progress: complete or fail it first'
    );
  });
});

describe('requireBegunTurn', () => {
  it('hands back the begun turn, and refuses an implicit turn or none', () => {
    expect(requireBegunTurn(begun)).toBe(begun);
    for (const active of [implicit, undefined]) {
      expect(() => requireBegunTurn(active)).toThrow(
        "No turn was begun with the player's input: begin a turn first"
      );
    }
  });
});

describe('requireTurnInProgress', () => {
  it('hands back a begun or an implicit turn, and refuses none', () => {
    expect(requireTurnInProgress(begun)).toBe(begun);
    expect(requireTurnInProgress(implicit)).toBe(implicit);
    expect(() => requireTurnInProgress(undefined)).toThrow('No turn is in progress');
  });
});
