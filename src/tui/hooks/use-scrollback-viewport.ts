import { useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useInput } from 'ink';
import type { SelectionAction } from './use-selection.js';
import { terminalSize } from '../terminal-size.js';

/** Scroll offset that follows the newest line. */
export const STICKY_BOTTOM = -1;

const HEADER_ROWS = 2;
const FOOTER_ROWS = 1;

/** The rendered scrollback lines, as the scrollback last reported them. */
export type ScrollbackLines = {
  lines: string[];
  firstVisibleBufferLine: number;
};

export type ScrollbackViewport = {
  totalRows: number;
  totalCols: number;
  viewportHeight: number;
  /** First terminal row of the scrollback viewport. */
  yTop: number;
  /** Terminal row just below the scrollback viewport. */
  yBottom: number;
  scrollbackLinesRef: RefObject<ScrollbackLines>;
  /** Scroll offset for the scrollback, with the sticky bottom resolved to "as far as possible". */
  effectiveOffset: number;
  setScrollOffset: Dispatch<SetStateAction<number>>;
  scrollUp: (step: number) => void;
  scrollDown: (step: number) => void;
};

type LayoutInput = {
  input: string;
  showPopup: boolean;
  popupMatchCount: number;
};

/**
 * Splits the terminal between header, scrollback, popup, input box and footer, and tracks how far
 * the scrollback is scrolled.
 */
export function useScrollbackViewport({
  input,
  showPopup,
  popupMatchCount
}: LayoutInput): ScrollbackViewport {
  const [scrollOffset, setScrollOffset] = useState<number>(STICKY_BOTTOM);
  const scrollbackLinesRef = useRef<ScrollbackLines>({
    lines: [],
    firstVisibleBufferLine: 0
  });

  const totalRows = terminalSize().rows ?? 24;
  const totalCols = terminalSize().columns ?? 80;
  const inputContentRows = Math.min(8, Math.max(1, input.split('\n').length));
  const INPUT_ROWS = inputContentRows + 2;
  const popupRows = showPopup ? Math.min(8, popupMatchCount) + 2 : 0;
  const viewportHeight = Math.max(
    3,
    totalRows - HEADER_ROWS - FOOTER_ROWS - INPUT_ROWS - popupRows
  );

  const Y_TOP = HEADER_ROWS;
  const Y_BOTTOM = Y_TOP + viewportHeight;

  function getMaxScrollOffset(): number {
    return Math.max(0, scrollbackLinesRef.current.lines.length - viewportHeight);
  }

  function scrollUp(step: number): void {
    setScrollOffset((cur) => {
      const maxOffset = getMaxScrollOffset();
      if (maxOffset === 0) return STICKY_BOTTOM;
      const base = cur === STICKY_BOTTOM ? maxOffset : Math.min(cur, maxOffset);
      return Math.max(0, base - step);
    });
  }

  function scrollDown(step: number): void {
    setScrollOffset((cur) => {
      if (cur === STICKY_BOTTOM) return STICKY_BOTTOM;
      const maxOffset = getMaxScrollOffset();
      const next = cur + step;
      return next >= maxOffset ? STICKY_BOTTOM : next;
    });
  }

  const effectiveOffset = scrollOffset === STICKY_BOTTOM ? Number.MAX_SAFE_INTEGER : scrollOffset;

  return {
    totalRows,
    totalCols,
    viewportHeight,
    yTop: Y_TOP,
    yBottom: Y_BOTTOM,
    scrollbackLinesRef,
    effectiveOffset,
    setScrollOffset,
    scrollUp,
    scrollDown
  };
}

/**
 * PageUp/PageDown scroll half a viewport and Ctrl+Home/End (or Ctrl+Up/Down) jump to either end,
 * except while the suggestion popup owns the keys.
 */
export function useScrollKeys(
  { viewportHeight, setScrollOffset, scrollUp, scrollDown }: ScrollbackViewport,
  showPopup: boolean,
  selectionDispatch: Dispatch<SelectionAction>
): void {
  useInput((_, key) => {
    if (showPopup) return;
    if (key.pageUp) {
      selectionDispatch({ type: 'clear' });
      scrollUp(Math.max(1, Math.floor(viewportHeight / 2)));
      return;
    }
    if (key.pageDown) {
      selectionDispatch({ type: 'clear' });
      scrollDown(Math.max(1, Math.floor(viewportHeight / 2)));
      return;
    }
    if (key.ctrl && (key.home || key.upArrow)) {
      selectionDispatch({ type: 'clear' });
      setScrollOffset(0);
      return;
    }
    if (key.ctrl && (key.end || key.downArrow)) {
      selectionDispatch({ type: 'clear' });
      setScrollOffset(STICKY_BOTTOM);
      return;
    }
  });
}
