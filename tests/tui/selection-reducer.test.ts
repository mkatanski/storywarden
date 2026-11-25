import { describe, expect, it } from 'vitest';
import { selectionReducer, type SelectionState } from '../../src/tui/hooks/use-selection.js';

const EMPTY: SelectionState = { selection: null, copiedCharCount: null };

describe('selectionReducer', () => {
  it('press sets an anchor and focus at the cell', () => {
    const next = selectionReducer(EMPTY, { type: 'press', line: 3, col: 4 });
    expect(next.selection).toEqual({
      anchor: { line: 3, col: 4 },
      focus: { line: 3, col: 4 },
      active: true
    });
  });

  it('drag moves only the focus', () => {
    const after = selectionReducer(selectionReducer(EMPTY, { type: 'press', line: 1, col: 1 }), {
      type: 'drag',
      line: 2,
      col: 5
    });
    expect(after.selection).toEqual({
      anchor: { line: 1, col: 1 },
      focus: { line: 2, col: 5 },
      active: true
    });
  });

  it('release flips active to false, keeps anchor/focus', () => {
    const s1 = selectionReducer(EMPTY, { type: 'press', line: 0, col: 0 });
    const s2 = selectionReducer(s1, { type: 'drag', line: 0, col: 3 });
    const s3 = selectionReducer(s2, { type: 'release' });
    expect(s3.selection).toEqual({
      anchor: { line: 0, col: 0 },
      focus: { line: 0, col: 3 },
      active: false
    });
  });

  it('copied sets copiedCharCount and clears the selection', () => {
    const s1 = selectionReducer(EMPTY, { type: 'press', line: 0, col: 0 });
    const s2 = selectionReducer(s1, { type: 'copied', count: 12 });
    expect(s2.selection).toBeNull();
    expect(s2.copiedCharCount).toBe(12);
  });

  it('clear resets selection and copiedCharCount', () => {
    const s1 = selectionReducer(EMPTY, { type: 'press', line: 0, col: 0 });
    const s2 = selectionReducer(s1, { type: 'clear' });
    expect(s2).toEqual(EMPTY);
  });
});
