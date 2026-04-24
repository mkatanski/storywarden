export type SelectionAnchor = {line: number; col: number};

export function extractSelection(
  lines: string[],
  a: SelectionAnchor,
  b: SelectionAnchor,
): string {
  if (lines.length === 0) return '';
  const [start, end] =
    a.line < b.line || (a.line === b.line && a.col <= b.col) ? [a, b] : [b, a];

  if (start.line === end.line) {
    const text = lines[start.line] ?? '';
    return text.slice(start.col, Math.min(end.col, text.length));
  }

  const out: string[] = [];
  const firstLine = lines[start.line] ?? '';
  out.push(firstLine.slice(start.col));
  for (let i = start.line + 1; i < end.line && i < lines.length; i++) {
    out.push(lines[i] ?? '');
  }
  const lastLine = lines[end.line] ?? '';
  out.push(lastLine.slice(0, Math.min(end.col, lastLine.length)));
  return out.join('\n');
}
