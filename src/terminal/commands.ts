export type ParsedCommand = {
  name: string;
  args: string[];
};

export function parseCommand(input: string): ParsedCommand | null {
  if (!input.startsWith('/')) {
    return null;
  }

  const command = input.slice(1).trim();
  if (!command) {
    return null;
  }

  const [name, ...args] = command.split(/\s+/);
  return { name, args };
}
