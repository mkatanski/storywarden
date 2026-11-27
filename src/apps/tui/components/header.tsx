import { Box, Text } from 'ink';
import type { HeaderView } from '../controller/view.js';

type Props = {
  view: HeaderView;
};

export function Header({ view }: Props) {
  const { activeCampaign, activeSession, systemModule, playMode, phase } = view;
  return (
    <Box flexDirection="column">
      <Box flexDirection="row">
        <Text bold>codex-dm</Text>
        {activeCampaign ? (
          <>
            <Text dimColor> · </Text>
            <Text>{activeCampaign.name}</Text>
          </>
        ) : null}
        {activeSession ? (
          <>
            <Text dimColor> · </Text>
            <Text>{activeSession.title}</Text>
          </>
        ) : null}
        {systemModule ? (
          <>
            <Text dimColor> · </Text>
            <Text>
              {systemModule.id}@{systemModule.version}
            </Text>
          </>
        ) : null}
      </Box>
      <Box flexDirection="row">
        <Text dimColor>
          {playMode ? `play=${playMode} · ` : ''}phase={phase}
        </Text>
      </Box>
    </Box>
  );
}
