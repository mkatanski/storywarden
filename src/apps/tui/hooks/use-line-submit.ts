import type { Dispatch, SetStateAction } from 'react';
import { useApp } from 'ink';
import { STICKY_BOTTOM } from './use-scrollback-viewport.js';
import type { SelectionTracking } from './use-selection-tracking.js';

type LineSubmitDeps = {
  submit: (text: string) => Promise<void>;
  selection: SelectionTracking;
  setInput: (value: string) => void;
  setPopupDismissed: Dispatch<SetStateAction<boolean>>;
  setScrollOffset: Dispatch<SetStateAction<number>>;
};

/**
 * Handles a submitted input line. `/quit` runs inside the TUI; any other non-empty line goes to the
 * controller.
 */
export function useLineSubmit({
  submit,
  selection: { selectionDispatch, selectionSnapshotRef },
  setInput,
  setPopupDismissed,
  setScrollOffset
}: LineSubmitDeps): (text: string) => Promise<void> {
  const { exit } = useApp();

  return async (text: string) => {
    selectionDispatch({ type: 'clear' });
    const line = text.trim();
    if (line === '') return;
    if (line === '/quit') {
      selectionDispatch({ type: 'clear' });
      selectionSnapshotRef.current = null;
      setInput('');
      exit();
      return;
    }
    setInput('');
    setPopupDismissed(false);
    setScrollOffset(STICKY_BOTTOM);
    await submit(line);
  };
}
