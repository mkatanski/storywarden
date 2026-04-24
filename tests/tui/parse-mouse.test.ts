import {describe, expect, it} from 'vitest';
import {parseMouseEvents} from '../../src/tui/mouse/parse.js';

describe('parseMouseEvents', () => {
  it('returns an empty array for input with no SGR mouse sequence', () => {
    expect(parseMouseEvents('hello')).toEqual([]);
    expect(parseMouseEvents('')).toEqual([]);
  });

  it('parses wheel-up as kind=wheel-up with 0-indexed coords', () => {
    expect(parseMouseEvents('[<64;12;5M')).toEqual([
      {kind: 'wheel-up', x: 11, y: 4}
    ]);
  });

  it('parses wheel-down as kind=wheel-down', () => {
    expect(parseMouseEvents('[<65;3;9M')).toEqual([
      {kind: 'wheel-down', x: 2, y: 8}
    ]);
  });

  it('parses left press, drag, and release for button 0', () => {
    expect(parseMouseEvents('[<0;10;20M')).toEqual([
      {kind: 'press', button: 'left', x: 9, y: 19}
    ]);
    expect(parseMouseEvents('[<32;11;20M')).toEqual([
      {kind: 'drag', button: 'left', x: 10, y: 19}
    ]);
    expect(parseMouseEvents('[<0;11;20m')).toEqual([
      {kind: 'release', x: 10, y: 19}
    ]);
  });

  it('parses middle (1) and right (2) press events', () => {
    expect(parseMouseEvents('[<1;5;5M')).toEqual([
      {kind: 'press', button: 'middle', x: 4, y: 4}
    ]);
    expect(parseMouseEvents('[<2;5;5M')).toEqual([
      {kind: 'press', button: 'right', x: 4, y: 4}
    ]);
  });

  it('extracts multiple consecutive sequences from one input', () => {
    const out = parseMouseEvents('[<64;1;1M[<65;2;2M[<0;3;3M');
    expect(out).toHaveLength(3);
    expect(out[0]?.kind).toBe('wheel-up');
    expect(out[1]?.kind).toBe('wheel-down');
    expect(out[2]?.kind).toBe('press');
  });

  it('tolerates a leading escape byte if Ink ever passes it through', () => {
    expect(parseMouseEvents('\u001b[<64;1;1M')).toEqual([
      {kind: 'wheel-up', x: 0, y: 0}
    ]);
  });
});
