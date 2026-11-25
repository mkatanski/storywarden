import { describe, expect, it } from 'vitest';
import { buildOsc52 } from '../../src/tui/mouse/osc52.js';

describe('buildOsc52', () => {
  it('wraps base64 of UTF-8 text in the OSC 52 sequence', () => {
    const out = buildOsc52('hi');
    expect(out).toBe(`\u001b]52;c;${Buffer.from('hi', 'utf8').toString('base64')}\u0007`);
  });

  it('truncates payloads above the 64 KB limit', () => {
    const huge = 'x'.repeat(100_000);
    const out = buildOsc52(huge);
    const prefix = '\u001b]52;c;';
    const terminator = '\u0007';
    expect(out.startsWith(prefix)).toBe(true);
    expect(out.endsWith(terminator)).toBe(true);
    const payload = out.slice(prefix.length, -terminator.length);
    const decoded = Buffer.from(payload, 'base64').toString('utf8');
    expect(decoded.length).toBe(64 * 1024);
    expect(decoded).toBe('x'.repeat(64 * 1024));
  });
});
