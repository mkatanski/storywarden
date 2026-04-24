import React, {useEffect, useRef, useState} from 'react';
import {Box, Text, useInput} from 'ink';

type InputBoxProps = {
  value: string;
  onChange: (next: string) => void;
  onSubmit: (text: string) => void;
  disabled?: boolean;
  suppressSubmit?: boolean;
};

const MAX_VISIBLE_ROWS = 8;
const CURSOR_CHAR = '\u2588';

type Key = Parameters<Parameters<typeof useInput>[0]>[1];

const MOUSE_OR_CSI_FRAGMENT =
  /(?:\x1b?\[<\d+;\d+;\d+[Mm])|\x1b\[[\d;]*[A-Za-z]/g;

function stripMouseFragments(input: string): string {
  return input.replace(MOUSE_OR_CSI_FRAGMENT, '');
}

function isPrintable(input: string, key: Key): boolean {
  if (input.length === 0) return false;
  if (key.ctrl || key.meta || key.escape) return false;
  if (key.return || key.backspace || key.delete) return false;
  if (key.leftArrow || key.rightArrow || key.upArrow || key.downArrow) {
    return false;
  }
  if (key.tab) return false;
  return true;
}

function locateCursor(
  lines: string[],
  cursor: number
): {row: number; col: number} {
  let remaining = cursor;
  for (let row = 0; row < lines.length; row++) {
    const len = lines[row]!.length;
    if (remaining <= len) {
      return {row, col: remaining};
    }
    remaining -= len + 1;
  }
  const row = lines.length - 1;
  return {row, col: lines[row]!.length};
}

function offsetForRowCol(
  lines: string[],
  row: number,
  col: number
): number {
  let offset = 0;
  for (let i = 0; i < row; i++) {
    offset += lines[i]!.length + 1;
  }
  const clampedCol = Math.min(col, lines[row]!.length);
  return offset + clampedCol;
}

export function InputBox({
  value,
  onChange,
  onSubmit,
  disabled = false,
  suppressSubmit = false,
}: InputBoxProps) {
  const [cursor, setCursor] = useState<number>(value.length);
  const preferredColRef = useRef<number | null>(null);

  useEffect(() => {
    setCursor((prev) => Math.min(prev, value.length));
  }, [value.length]);

  useInput(
    (input, key) => {
      if (key.return && !key.shift && !key.alt && !key.meta) {
        if (suppressSubmit) {
          return;
        }
        preferredColRef.current = null;
        onSubmit(value);
        return;
      }

      if (key.return && (key.shift || key.alt || key.meta)) {
        preferredColRef.current = null;
        const next = value.slice(0, cursor) + '\n' + value.slice(cursor);
        onChange(next);
        setCursor(cursor + 1);
        return;
      }

      if (key.ctrl && input === 'u') {
        preferredColRef.current = null;
        onChange('');
        setCursor(0);
        return;
      }

      if (key.backspace) {
        preferredColRef.current = null;
        if (cursor === 0) return;
        const next = value.slice(0, cursor - 1) + value.slice(cursor);
        onChange(next);
        setCursor(cursor - 1);
        return;
      }

      if (key.delete) {
        preferredColRef.current = null;
        if (cursor >= value.length) return;
        const next = value.slice(0, cursor) + value.slice(cursor + 1);
        onChange(next);
        return;
      }

      if (key.leftArrow) {
        preferredColRef.current = null;
        setCursor(Math.max(0, cursor - 1));
        return;
      }

      if (key.rightArrow) {
        preferredColRef.current = null;
        setCursor(Math.min(value.length, cursor + 1));
        return;
      }

      if (key.upArrow || key.downArrow) {
        const lines = value.split('\n');
        const {row, col} = locateCursor(lines, cursor);
        const targetRow = key.upArrow ? row - 1 : row + 1;
        if (targetRow < 0 || targetRow >= lines.length) return;
        if (preferredColRef.current === null) {
          preferredColRef.current = col;
        }
        setCursor(
          offsetForRowCol(lines, targetRow, preferredColRef.current)
        );
        return;
      }

      if (isPrintable(input, key)) {
        // Ink delivers multi-character input (typed bursts or paste) in a single
        // call; embedded newlines arrive as part of the string. Inserting input as-is
        // handles both cases without a separate usePaste listener.
        //
        // When a burst includes mouse CSI fragments (SGR sequences), strip them
        // and insert only the remaining printable text — rejecting the whole
        // burst would drop legitimate trailing characters.
        const cleaned = stripMouseFragments(input);
        if (cleaned.length === 0) return;
        preferredColRef.current = null;
        const next = value.slice(0, cursor) + cleaned + value.slice(cursor);
        onChange(next);
        setCursor(cursor + cleaned.length);
      }
    },
    {isActive: !disabled}
  );

  const lines = value.split('\n');
  const {row: cursorRow, col: cursorCol} = locateCursor(lines, cursor);
  const start = Math.max(0, cursorRow - (MAX_VISIBLE_ROWS - 1));
  const end = Math.min(lines.length, start + MAX_VISIBLE_ROWS);
  const visibleLines = lines.slice(start, end);

  return (
    <Box
      borderStyle="round"
      borderDimColor={disabled}
      paddingX={1}
      flexDirection="column"
    >
      {visibleLines.map((line, i) => {
        const absoluteRow = start + i;
        const isCursorRow = absoluteRow === cursorRow && !disabled;
        if (!isCursorRow) {
          return (
            <Text key={`row-${absoluteRow}`}>{line.length > 0 ? line : ' '}</Text>
          );
        }
        const left = line.slice(0, cursorCol);
        const right = line.slice(cursorCol);
        return (
          <Text key={`row-${absoluteRow}`}>
            {left}
            <Text color="cyan">{CURSOR_CHAR}</Text>
            {right}
          </Text>
        );
      })}
    </Box>
  );
}
