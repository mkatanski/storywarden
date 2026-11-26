import { useMouse } from './use-mouse.js';
import type { ScrollbackViewport } from './use-scrollback-viewport.js';
import type { SelectionTracking } from './use-selection-tracking.js';
import { extractSelection } from '../mouse/extract-selection.js';
import { buildOsc52 } from '../mouse/osc52.js';

/** Width of the role label ("you ▸ ") in front of every scrollback line. */
const LABEL_WIDTH = 6;

/**
 * Mouse over the scrollback: the wheel scrolls a quarter viewport, and a left-button drag selects
 * text that is copied to the clipboard (OSC 52) on release.
 */
export function useScrollbackMouse(
  { selectionDispatch, selectionSnapshotRef }: SelectionTracking,
  { viewportHeight, yTop, yBottom, scrollbackLinesRef, scrollUp, scrollDown }: ScrollbackViewport
): void {
  function toBufferCoord(x: number, y: number): { line: number; col: number } | null {
    if (y < yTop || y >= yBottom) return null;
    const terminalRow = y - yTop;
    const bufferLine = scrollbackLinesRef.current.firstVisibleBufferLine + terminalRow;
    const col = Math.max(0, x - LABEL_WIDTH);
    return { line: bufferLine, col };
  }

  useMouse((event) => {
    if (event.kind === 'wheel-up') {
      scrollUp(Math.max(1, Math.floor(viewportHeight / 4)));
      return;
    }
    if (event.kind === 'wheel-down') {
      scrollDown(Math.max(1, Math.floor(viewportHeight / 4)));
      return;
    }
    if (event.kind === 'press' && event.button === 'left') {
      const coord = toBufferCoord(event.x, event.y);
      if (coord) {
        selectionSnapshotRef.current = {
          anchor: { line: coord.line, col: coord.col },
          focus: { line: coord.line, col: coord.col },
          active: true
        };
        selectionDispatch({ type: 'press', line: coord.line, col: coord.col });
      }
      return;
    }
    if (event.kind === 'drag' && event.button === 'left') {
      const current = selectionSnapshotRef.current;
      if (!current) return;
      const coord = toBufferCoord(event.x, event.y);
      if (coord) {
        selectionSnapshotRef.current = {
          ...current,
          focus: { line: coord.line, col: coord.col },
          active: true
        };
        selectionDispatch({ type: 'drag', line: coord.line, col: coord.col });
      }
      return;
    }
    if (event.kind === 'release') {
      const current = selectionSnapshotRef.current;
      if (current && current.active) {
        const text = extractSelection(
          scrollbackLinesRef.current.lines,
          current.anchor,
          current.focus
        );
        if (text.length > 0) {
          process.stdout.write(buildOsc52(text));
          selectionDispatch({ type: 'copied', count: text.length });
          selectionSnapshotRef.current = null;
        } else {
          selectionDispatch({ type: 'clear' });
          selectionSnapshotRef.current = null;
        }
      }
      return;
    }
  });
}
