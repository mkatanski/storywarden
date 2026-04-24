import React, {useEffect} from 'react';
import {Box, Text} from 'ink';
import {Spinner} from '@inkjs/ui';
import type {Message} from '../hooks/use-messages.js';
import type {Selection} from '../hooks/use-selection.js';
import {renderMarkdown} from '../markdown/render.js';

type MessageRole = Message['role'];

const LABELS: Record<MessageRole, string> = {
  user: 'you ▸',
  gm: 'GM  ▸',
  system: 'sys ▸',
};
const COLORS: Record<MessageRole, string> = {
  user: 'cyan',
  gm: 'green',
  system: 'gray',
};
const LABEL_WIDTH = 6;
const ANSI_SGR = /\u001b\[[0-9;]*m/g;

type Props = {
  messages: Message[];
  pending: string | null;
  scrollOffset: number;
  viewportHeight: number;
  viewportWidth: number;
  selection?: Selection | null;
  onLinesComputed?: (lines: string[], firstVisibleBufferLine: number) => void;
};

type LineMeta = {
  role: MessageRole;
  label: string;
  color: string;
  dim: boolean;
  isFirstRow: boolean;
};

type Line = {
  key: string;
  node: React.ReactNode;
  text: string;
  meta: LineMeta | null;
};

function wrapPlain(text: string, width: number): string[] {
  const out: string[] = [];
  for (const raw of text.split('\n')) {
    if (raw.length <= width) {
      out.push(raw);
      continue;
    }
    let rest = raw;
    while (rest.length > width) {
      out.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    if (rest.length > 0) {
      out.push(rest);
    }
  }
  return out;
}

function stripAnsi(text: string): string {
  return text.replace(ANSI_SGR, '');
}

function messageToLines(message: Message, bodyWidth: number): Line[] {
  const lines: Line[] = [];
  const label = LABELS[message.role];
  const color = COLORS[message.role];
  const dim = message.role === 'system';
  const raw = message.role === 'gm' ? renderMarkdown(message.text) : message.text;
  const bodyLines =
    message.role === 'gm' ? raw.split('\n') : wrapPlain(raw, bodyWidth);
  const first = bodyLines[0] ?? '';
  lines.push({
    key: `${message.id}-0`,
    node: (
      <Box>
        <Text color={color}>{label} </Text>
        <Text dimColor={dim}>{first}</Text>
      </Box>
    ),
    text: message.role === 'gm' ? stripAnsi(first) : first,
    meta: {role: message.role, label, color, dim, isFirstRow: true},
  });
  for (let i = 1; i < bodyLines.length; i++) {
    const bodyLine = bodyLines[i] ?? '';
    lines.push({
      key: `${message.id}-${i}`,
      node: (
        <Box>
          <Text>{' '.repeat(LABEL_WIDTH)}</Text>
          <Text dimColor={dim}>{bodyLine}</Text>
        </Box>
      ),
      text: message.role === 'gm' ? stripAnsi(bodyLine) : bodyLine,
      meta: {role: message.role, label, color, dim, isFirstRow: false},
    });
  }
  lines.push({
    key: `${message.id}-spacer`,
    node: <Text> </Text>,
    text: '',
    meta: null,
  });
  return lines;
}

export function buildScrollbackLines(
  messages: Message[],
  bodyWidth: number,
): Line[] {
  const allLines: Line[] = [];
  for (const m of messages) {
    allLines.push(...messageToLines(m, bodyWidth));
  }
  return allLines;
}

function normalizeSelection(selection: Selection): {
  start: {line: number; col: number};
  end: {line: number; col: number};
} {
  const {anchor, focus} = selection;
  const startFirst =
    anchor.line < focus.line ||
    (anchor.line === focus.line && anchor.col <= focus.col);
  return startFirst
    ? {start: anchor, end: focus}
    : {start: focus, end: anchor};
}

function buildHighlightedNode(line: Line, selStart: number, selEnd: number): React.ReactNode {
  const meta = line.meta;
  const text = line.text;
  const clampedStart = Math.max(0, Math.min(selStart, text.length));
  const clampedEnd = Math.max(clampedStart, Math.min(selEnd, text.length));
  const pre = text.slice(0, clampedStart);
  const selected = text.slice(clampedStart, clampedEnd);
  const post = text.slice(clampedEnd);
  if (!meta) {
    return (
      <Box>
        <Text>{pre}</Text>
        <Text inverse>{selected}</Text>
        <Text>{post}</Text>
      </Box>
    );
  }
  const {label, color, dim, isFirstRow} = meta;
  return (
    <Box>
      {isFirstRow ? (
        <Text color={color}>{label} </Text>
      ) : (
        <Text>{' '.repeat(LABEL_WIDTH)}</Text>
      )}
      <Text dimColor={dim}>{pre}</Text>
      <Text inverse>{selected}</Text>
      <Text dimColor={dim}>{post}</Text>
    </Box>
  );
}

export function applySelectionHighlight(
  lines: Line[],
  selection: Selection | null,
): Line[] {
  if (!selection) return lines;
  const {start, end} = normalizeSelection(selection);
  if (start.line === end.line && start.col === end.col) return lines;
  return lines.map((line, index) => {
    if (index < start.line || index > end.line) return line;
    const textLen = line.text.length;
    let selStart: number;
    let selEnd: number;
    if (index === start.line && index === end.line) {
      selStart = start.col;
      selEnd = end.col;
    } else if (index === start.line) {
      selStart = start.col;
      selEnd = textLen;
    } else if (index === end.line) {
      selStart = 0;
      selEnd = end.col;
    } else {
      selStart = 0;
      selEnd = textLen;
    }
    return {
      ...line,
      node: buildHighlightedNode(line, selStart, selEnd),
    };
  });
}

export function Scrollback({
  messages,
  pending,
  scrollOffset,
  viewportHeight,
  viewportWidth,
  selection = null,
  onLinesComputed,
}: Props) {
  const bodyWidth = Math.max(8, viewportWidth - LABEL_WIDTH - 1);
  const baseLines: Line[] = buildScrollbackLines(messages, bodyWidth);
  const allLines: Line[] = applySelectionHighlight(baseLines, selection);
  if (pending !== null) {
    allLines.push({
      key: 'pending-spinner',
      node: (
        <Box>
          <Spinner label={pending} />
        </Box>
      ),
      text: '',
      meta: null,
    });
  }
  const total = allLines.length;
  const maxOffset = Math.max(0, total - viewportHeight);
  const offset = Math.max(0, Math.min(scrollOffset, maxOffset));
  const visible = allLines.slice(offset, offset + viewportHeight);

  useEffect(() => {
    if (onLinesComputed) {
      onLinesComputed(
        allLines.map((l) => l.text),
        offset,
      );
    }
  }, [messages.length, offset, pending, viewportHeight, viewportWidth, onLinesComputed, allLines]);

  return (
    <Box flexDirection="column">
      {visible.map((l) => (
        <React.Fragment key={l.key}>{l.node}</React.Fragment>
      ))}
    </Box>
  );
}

export {messageToLines};
