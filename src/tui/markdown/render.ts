import { Chalk } from 'chalk';
import { Marked } from 'marked';
import { markedTerminal } from 'marked-terminal';
import { terminalSize } from '../terminal-size.js';

const MAX_BYTES = 8 * 1024;

// Force a color level so ANSI styles are emitted even when stdout is not a TTY
// (e.g. during tests). The TUI always renders through Ink which handles its
// own ANSI output, so forcing level 1 here is safe.
const styler = new Chalk({ level: 1 });

function truncateToBytes(input: string, maxBytes: number): string {
  const buffer = Buffer.from(input, 'utf8');
  if (buffer.length <= maxBytes) {
    return input;
  }
  // Node's Buffer → String conversion is UTF-8 safe; any incomplete trailing
  // multi-byte sequence in the slice is replaced with U+FFFD which is fine
  // because we append an explicit truncation marker.
  const slice = buffer.subarray(0, maxBytes).toString('utf8');
  return `${slice}\n\n… (truncated)`;
}

// Memoize a `Marked` instance per width. `marked.use()` appends extensions
// rather than replacing them, so reusing the shared `marked` singleton would
// stack a new `markedTerminal` extension on every render. A local `Marked`
// instance owned by this module keeps each width's configuration isolated.
const markedByWidth = new Map<number, Marked>();

function getMarked(width: number): Marked {
  let m = markedByWidth.get(width);
  if (!m) {
    m = new Marked(
      markedTerminal({
        reflowText: true,
        width,
        emoji: false,
        unescape: true,
        strong: styler.bold,
        em: styler.italic,
        codespan: styler.yellow,
        code: styler.yellow,
        heading: styler.green.bold,
        firstHeading: styler.magenta.underline.bold,
        blockquote: styler.gray.italic,
        link: styler.blue,
        href: styler.blue.underline,
        del: styler.dim.gray.strikethrough
      })
    );
    markedByWidth.set(width, m);
  }
  return m;
}

export function renderMarkdown(input: string): string {
  const raw = truncateToBytes(input, MAX_BYTES);
  const width = Math.max(20, (terminalSize().columns ?? 80) - 6);
  const output = getMarked(width).parse(raw, { async: false });
  return output.replace(/\n+$/, '');
}
