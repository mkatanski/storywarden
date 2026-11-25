import React from 'react';
import { Box, Text } from 'ink';
import { Spinner } from '@inkjs/ui';
import { THINKING_LABEL } from '../text.js';

type Props = { pending: boolean; status?: string | null };

export function Footer({ pending, status }: Props) {
  if (pending) {
    return (
      <Box>
        <Spinner label={THINKING_LABEL} />
      </Box>
    );
  }
  if (status) {
    return (
      <Box>
        <Text dimColor>{status}</Text>
      </Box>
    );
  }
  return (
    <Box>
      <Text dimColor>enter submit · shift+enter newline · ctrl+c exit</Text>
    </Box>
  );
}
