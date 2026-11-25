import { describe, expect, it } from 'vitest';
import { stripMouseFragments } from '../../src/tui/mouse/strip-fragments.js';

const ESC = '\u001b';

describe('stripMouseFragments', () => {
  it('removes SGR mouse reports with and without the leading ESC', () => {
    expect(stripMouseFragments(`a${ESC}[<0;10;5Mb`)).toBe('ab');
    expect(stripMouseFragments('a[<64;1;1mb')).toBe('ab');
  });

  it('removes CSI sequences only when they start with ESC', () => {
    expect(stripMouseFragments(`x${ESC}[Ay${ESC}[1;5Dz`)).toBe('xyz');
    expect(stripMouseFragments('[A is plain text')).toBe('[A is plain text');
  });

  it('keeps an ESC that does not start a sequence', () => {
    expect(stripMouseFragments(`${ESC}x`)).toBe(`${ESC}x`);
    expect(stripMouseFragments(`a${ESC}`)).toBe(`a${ESC}`);
  });

  it('removes consecutive fragments in one pass', () => {
    expect(stripMouseFragments(`[<0;1;1M${ESC}[<0;1;1mhello`)).toBe('hello');
  });
});
