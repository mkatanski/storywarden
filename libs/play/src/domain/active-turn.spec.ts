import { describe, expect, it } from 'vitest';
import {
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

  it('hands back only the turn it expects', () => {
    expect(requireTurnInProgress(begun, 'turn-1')).toBe(begun);
    expect(() => requireTurnInProgress(implicit, 'turn-1')).toThrow(
      'Turn turn-1 is not in progress'
    );
    expect(() => requireTurnInProgress(undefined, 'turn-1')).toThrow('No turn is in progress');
  });
});
