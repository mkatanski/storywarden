import type { ActiveTurn, ImplicitTurn } from './active-turn';
import { GmTurnError } from './gm-turn.error';
import type { LifecycleStep, LifecycleStepOf } from './lifecycle-step';
import { LifecycleStepError } from './lifecycle-step.error';
import { SessionEndedError } from './session-ended.error';

/**
 * What a live session has in progress: its turn, begun or implicit, and the step of its opening
 * or wrap-up that the GM began.
 */
export type SessionProgress = {
  readonly turn: ActiveTurn | undefined;
  readonly step: LifecycleStep | undefined;
};

/** A step ended, and the implicit turn that ends before it. */
export type StepToEnd<K extends LifecycleStep['kind']> = {
  readonly step: LifecycleStepOf<K>;
  readonly implicitTurn: ImplicitTurn | undefined;
};

function isStepOf<K extends LifecycleStep['kind']>(
  step: LifecycleStep | undefined,
  kind: K
): step is LifecycleStepOf<K> {
  return step?.kind === kind;
}

/**
 * Before beginning a turn, the opening or the wrap-up: a begun turn or a begun step refuses it,
 * because the GM ends that first; an implicit turn in progress is handed back, to end first.
 */
export function implicitTurnToEnd({ turn, step }: SessionProgress): ImplicitTurn | undefined {
  if (turn?.kind === 'begun') {
    throw GmTurnError.inProgress(turn.turn.turnId);
  }

  if (step) {
    throw LifecycleStepError.inProgress(step.kind);
  }

  return turn;
}

/**
 * Before recording or failing the step of `kind`: a begun turn refuses it, and so does a session
 * that did not begin that step. Hands back the begun step, whose brief the record answers, and the
 * implicit turn in progress, to end first.
 */
export function stepToEnd<K extends LifecycleStep['kind']>(
  { turn, step }: SessionProgress,
  kind: K
): StepToEnd<K> {
  if (turn?.kind === 'begun') {
    throw GmTurnError.inProgress(turn.turn.turnId);
  }

  if (!isStepOf(step, kind)) {
    throw LifecycleStepError.notBegun(kind);
  }

  return { step, implicitTurn: turn };
}

/**
 * A session ends once, and nothing plays in it after that: a wrap-up is recorded, and an external
 * GM's read-only call runs outside a turn, only while the session is open.
 */
export function assertSessionOpen(status: 'open' | 'closed', sessionId: string): void {
  if (status === 'closed') {
    throw new SessionEndedError(sessionId);
  }
}
