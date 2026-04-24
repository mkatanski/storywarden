import React from 'react';
import {Box, Text} from 'ink';
import type {CommandSuggestion} from '../../app/command-catalog.js';

type Props = {
  commands: CommandSuggestion[];
  filter: string;
  selectedIndex: number;
};

export function filterCommands(
  commands: CommandSuggestion[],
  filter: string
): CommandSuggestion[] {
  const needle = filter.trim().toLowerCase();
  const matches =
    needle === ''
      ? commands
      : commands.filter((c) => c.name.toLowerCase().startsWith(needle));
  return matches.slice(0, 8);
}

export function SuggestionPopup({commands, filter, selectedIndex}: Props) {
  const matches = filterCommands(commands, filter);
  if (matches.length === 0) {
    return null;
  }
  return (
    <Box borderStyle="round" borderDimColor paddingX={1} flexDirection="column">
      {matches.map((cmd, i) => {
        const marker = i === selectedIndex ? '▸' : ' ';
        const argsHint = cmd.argsHint ? ` ${cmd.argsHint}` : '';
        return (
          <Box key={cmd.name}>
            <Text color={i === selectedIndex ? 'cyan' : undefined}>
              {marker} /{cmd.name}
              <Text dimColor>{argsHint}</Text>
              <Text dimColor>  {cmd.summary}</Text>
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}
