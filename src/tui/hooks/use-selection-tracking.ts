import { useEffect, useRef, type Dispatch, type RefObject } from 'react';
import {
  useSelection,
  type Selection,
  type SelectionAction,
  type SelectionState
} from './use-selection.js';

export type SelectionTracking = {
  selectionState: SelectionState;
  selectionDispatch: Dispatch<SelectionAction>;
  /**
   * The selection as the mouse handlers last left it. Press and drag update it synchronously, so
   * the release in the same input burst sees them before React re-renders.
   */
  selectionSnapshotRef: RefObject<Selection | null>;
};

export function useSelectionTracking(): SelectionTracking {
  const [selectionState, selectionDispatch] = useSelection();
  const selectionSnapshotRef = useRef<Selection | null>(selectionState.selection);
  useEffect(() => {
    selectionSnapshotRef.current = selectionState.selection;
  }, [selectionState.selection]);

  return { selectionState, selectionDispatch, selectionSnapshotRef };
}

type SelectionResetTriggers = {
  messageCount: number;
  showPopup: boolean;
  totalRows: number;
  totalCols: number;
};

/**
 * Expires the "copied" status after a moment and drops the selection whenever the content under it
 * moves: a new message, the suggestion popup opening, or a terminal resize.
 */
export function useSelectionResets(
  { selectionState, selectionDispatch, selectionSnapshotRef }: SelectionTracking,
  { messageCount, showPopup, totalRows, totalCols }: SelectionResetTriggers
): void {
  useEffect(() => {
    if (selectionState.copiedCharCount === null) return;
    const id = setTimeout(() => {
      selectionDispatch({ type: 'clear' });
    }, 1500);
    return () => {
      clearTimeout(id);
    };
  }, [selectionState.copiedCharCount]);

  useEffect(() => {
    selectionDispatch({ type: 'clear' });
  }, [messageCount]);

  useEffect(() => {
    if (showPopup) {
      selectionDispatch({ type: 'clear' });
      selectionSnapshotRef.current = null;
    }
  }, [showPopup]);

  useEffect(() => {
    selectionDispatch({ type: 'clear' });
    selectionSnapshotRef.current = null;
  }, [totalRows, totalCols]);
}
