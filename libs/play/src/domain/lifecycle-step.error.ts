import type { LifecycleStep } from './lifecycle-step';

const STEP_NAMES: Record<LifecycleStep['kind'], string> = {
  session_opening: 'opening',
  session_wrap_up: 'wrap-up'
};

/**
 * A step of the session's opening or wrap-up cannot run as asked: another step is begun, the step
 * to record or fail was not begun, or the session ended. The message says what the GM does next.
 */
export class LifecycleStepError extends Error {
  override readonly name = 'LifecycleStepError';

  private constructor(message: string) {
    super(message);
  }

  /** A begun step ends, recorded or failed, before a turn or another step begins. */
  static inProgress(kind: LifecycleStep['kind']): LifecycleStepError {
    return new LifecycleStepError(
      `The session's ${STEP_NAMES[kind]} is in progress: record or fail it first`
    );
  }

  /** Recording or failing a step needs that step begun, so the record matches its brief. */
  static notBegun(kind: LifecycleStep['kind']): LifecycleStepError {
    return new LifecycleStepError(
      `The session's ${STEP_NAMES[kind]} was not begun: begin it first`
    );
  }

  /** A session that ended takes no wrap-up any more. */
  static sessionEnded(sessionId: string): LifecycleStepError {
    return new LifecycleStepError(`Session ${sessionId} has ended`);
  }
}
