import { useEffect, useRef, useState } from 'react';
import { useApp, useInput } from 'ink';

type CtrlCExitOptions = {
  /** True while the controller handles a line, for example while the GM is thinking. */
  pending: boolean;
  /** Ends the process without waiting for the controller call that is still running. */
  onForceExit: () => void;
};

/**
 * Ctrl+C exits the TUI when it is idle. While a line is pending the GM call cannot be cancelled, so
 * the first press only arms a force exit (the footer shows a hint) and a second press while the
 * line is still pending calls `onForceExit`. The armed state clears when the line finishes.
 */
export function useCtrlCExit({ pending, onForceExit }: CtrlCExitOptions): {
  forceExitArmed: boolean;
} {
  const { exit } = useApp();
  // The ref answers "was it already armed?" even when two presses arrive before a re-render.
  const armedRef = useRef(false);
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!pending) {
      armedRef.current = false;
      setArmed(false);
    }
  }, [pending]);

  useInput((input, key) => {
    if (!key.ctrl || input !== 'c') return;
    if (!pending) {
      exit();
      return;
    }
    if (armedRef.current) {
      onForceExit();
      return;
    }
    armedRef.current = true;
    setArmed(true);
  });

  return { forceExitArmed: pending && armed };
}
