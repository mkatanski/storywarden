import {describe, expect, it} from 'vitest';
import {renderMarkdown} from '../../src/tui/markdown/render.js';

describe('renderMarkdown', () => {
  it('wraps bold in ANSI bold sequences', () => {
    const out = renderMarkdown('hello **world**');
    expect(out).toContain('\u001b[1m');
    expect(out).toContain('world');
  });

  it('renders fenced code blocks including the code body', () => {
    const out = renderMarkdown('```ts\nconst x = 1;\n```');
    expect(out).toContain('const x = 1;');
  });

  it('truncates messages above 8192 bytes', () => {
    const huge = 'x'.repeat(10_000);
    const out = renderMarkdown(huge);
    expect(out).toMatch(/… \(truncated\)/);
  });

  it('truncates multibyte input without growing past the byte ceiling', () => {
    const emoji = '✨'.repeat(3000); // 3000 × 3 bytes = 9000 bytes
    const out = renderMarkdown(emoji);
    expect(out).toMatch(/… \(truncated\)/);
    expect(
      Buffer.byteLength(out.replace(/\u001b\[[0-9;]*m/g, ''), 'utf8')
    ).toBeLessThanOrEqual(
      8 * 1024 + 64 // generous buffer for the marker tail plus a potential U+FFFD replacement
    );
  });

  it('reflows text to the terminal width', () => {
    const previousColumns = process.stdout.columns;
    // @ts-expect-error override for test
    process.stdout.columns = 40;
    try {
      const out = renderMarkdown('a '.repeat(200).trim());
      const longestLine = Math.max(
        ...out
          .split('\n')
          .map((l) => l.replace(/\u001b\[[0-9;]*m/g, '').length)
      );
      expect(longestLine).toBeLessThanOrEqual(40);
    } finally {
      // @ts-expect-error restore
      process.stdout.columns = previousColumns;
    }
  });
});
