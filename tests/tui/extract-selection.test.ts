import { describe, expect, it } from 'vitest';
import { extractSelection } from '../../src/tui/mouse/extract-selection.js';

const LINES = ['alpha', 'bravo', 'charlie', 'delta'];

describe('extractSelection', () => {
  it('returns a single-line slice when start and end share a line', () => {
    const out = extractSelection(LINES, { line: 1, col: 1 }, { line: 1, col: 4 });
    expect(out).toBe('rav');
  });

  it('joins multiple lines with \\n', () => {
    const out = extractSelection(LINES, { line: 0, col: 2 }, { line: 2, col: 3 });
    expect(out).toBe('pha\nbravo\ncha');
  });

  it('normalizes a reversed range so end-before-start still works', () => {
    const out = extractSelection(LINES, { line: 2, col: 3 }, { line: 0, col: 2 });
    expect(out).toBe('pha\nbravo\ncha');
  });

  it('clamps columns that exceed the line length', () => {
    const out = extractSelection(LINES, { line: 0, col: 0 }, { line: 0, col: 99 });
    expect(out).toBe('alpha');
  });

  it('returns an empty string for a degenerate range', () => {
    expect(extractSelection(LINES, { line: 1, col: 3 }, { line: 1, col: 3 })).toBe('');
  });
});
