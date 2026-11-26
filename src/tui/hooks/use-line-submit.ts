import type { Dispatch, SetStateAction } from 'react';
import { useApp } from 'ink';
import type { MessagesAction } from './use-messages.js';
import { STICKY_BOTTOM } from './use-scrollback-viewport.js';
import type { SelectionTracking } from './use-selection-tracking.js';
import { buildDebugChatSamples } from '../debug-samples.js';

type LineSubmitDeps = {
  submit: (text: string) => Promise<void>;
  dispatch: Dispatch<MessagesAction>;
  selection: SelectionTracking;
  setInput: (value: string) => void;
  setPopupDismissed: Dispatch<SetStateAction<boolean>>;
  setScrollOffset: Dispatch<SetStateAction<number>>;
};

/**
 * Handles a submitted input line. `/quit` and `/debug-chat` run inside the TUI; any other non-empty
 * line goes to the shell.
 */
export function useLineSubmit({
  submit,
  dispatch,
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
    if (line === '/debug-chat') {
      setInput('');
      setPopupDismissed(false);
      setScrollOffset(STICKY_BOTTOM);
      for (const message of buildDebugChatSamples()) {
        dispatch({ type: 'append', message });
      }
      return;
    }
    setInput('');
    setPopupDismissed(false);
    setScrollOffset(STICKY_BOTTOM);
    await submit(line);
  };
}
