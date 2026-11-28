import { vi } from 'vitest';

/** Long enough for a frame under heavy parallel test load, and well inside the test timeout. */
const FRAME_TIMEOUT_MS = 5000;

const POLL_INTERVAL_MS = 5;

/**
 * Waits until the last frame of an `ink-testing-library` render passes `check`, an assertion
 * made with `expect`. If the frame never arrives, the last failed assertion is the test failure.
 *
 * Tests wait for the frame they expect instead of a fixed number of event-loop turns. React
 * renders some updates, such as a controller reply or state set by an effect, in a scheduler
 * task, and under parallel test load that task can run after a fixed wait.
 *
 * The frame alone does not mean the app is ready for the next key. Ink attaches and detaches
 * `useInput` listeners in passive effects, and React's scheduler can run those in a task after
 * the frame is drawn. A key written before that task runs never reaches the component. So once
 * the frame is there, this helper yields one `setImmediate`: the scheduler queued its task with
 * `setImmediate` when it committed the frame, so that task runs first.
 */
export async function waitForFrame(
  lastFrame: () => string | undefined,
  check: (frame: string) => void
): Promise<void> {
  await vi.waitFor(
    () => {
      check(lastFrame() ?? '');
    },
    { timeout: FRAME_TIMEOUT_MS, interval: POLL_INTERVAL_MS }
  );
  await new Promise((resolve) => setImmediate(resolve));
}
