import React from 'react';
import { Box, Text } from 'ink';
import { renderMarkdown } from '../markdown/render.js';
import type { Message } from '../hooks/use-messages.js';

const LABELS = { user: 'you', gm: 'GM ', system: 'sys' } as const;
const COLORS = { user: 'cyan', gm: 'green', system: 'gray' } as const;

export function MessageView({ message }: { message: Message }) {
  const label = LABELS[message.role];
  const color = COLORS[message.role];
  const body = message.role === 'gm' ? renderMarkdown(message.text) : message.text;
  return (
    <Box flexDirection="row" marginBottom={1}>
      <Text color={color}>{label} ▸ </Text>
      <Box flexDirection="column" flexGrow={1}>
        {body.split('\n').map((line, i) => (
          <Text key={i} dimColor={message.role === 'system'}>
            {line}
          </Text>
        ))}
      </Box>
    </Box>
  );
}
