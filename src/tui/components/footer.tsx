import { Box, Text } from 'ink';
import { Spinner } from '@inkjs/ui';
import { FORCE_EXIT_HINT, THINKING_LABEL } from '../text.js';

type Props = { pending: boolean; status?: string | null; forceExitArmed?: boolean };

export function Footer({ pending, status, forceExitArmed = false }: Props) {
  if (pending) {
    return (
      <Box>
        <Spinner
          label={forceExitArmed ? `${THINKING_LABEL} · ${FORCE_EXIT_HINT}` : THINKING_LABEL}
        />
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
