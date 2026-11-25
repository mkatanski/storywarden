const ESC = '\u001b';

// Sticky patterns, matched at an exact position. They start at "[" so the patterns themselves
// contain no control characters; the ESC prefix is checked separately.
const MOUSE_REPORT_BODY = /\[<\d+;\d+;\d+[Mm]/y;
const CSI_SEQUENCE_BODY = /\[[\d;]*[A-Za-z]/y;

function matchLengthAt(pattern: RegExp, input: string, index: number) {
  pattern.lastIndex = index;
  const match = pattern.exec(input);
  return match ? match[0].length : 0;
}

/**
 * Removes terminal input noise from typed text, scanning left to right:
 * - SGR mouse reports such as `ESC[<0;10;5M`, with or without the leading ESC (the terminal
 *   reader sometimes consumes the ESC as its own key event);
 * - CSI sequences such as `ESC[A` (arrow keys). Without ESC, `[A` is ordinary text and is kept.
 */
export function stripMouseFragments(input: string): string {
  let output = '';
  let index = 0;

  while (index < input.length) {
    const escapeLength = input.startsWith(ESC, index) ? ESC.length : 0;
    const bodyStart = index + escapeLength;
    const mouseLength = matchLengthAt(MOUSE_REPORT_BODY, input, bodyStart);
    const csiLength =
      mouseLength === 0 && escapeLength > 0
        ? matchLengthAt(CSI_SEQUENCE_BODY, input, bodyStart)
        : 0;
    const bodyLength = mouseLength || csiLength;

    if (bodyLength > 0) {
      index = bodyStart + bodyLength;
      continue;
    }

    output += input.charAt(index);
    index += 1;
  }

  return output;
}
