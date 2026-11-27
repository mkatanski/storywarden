import { describe, expect, it } from 'vitest';
import { parseCommand } from '#apps/tui/commands/parse-command.js';

describe('parseCommand', () => {
  it('parses /rules and /checkpoint commands', () => {
    expect(parseCommand('/rules stealth')).toEqual({
      name: 'rules',
      args: ['stealth']
    });

    expect(parseCommand('/checkpoint before-combat')).toEqual({
      name: 'checkpoint',
      args: ['before-combat']
    });

    expect(parseCommand('/audit')).toEqual({
      name: 'audit',
      args: []
    });

    expect(parseCommand('/policy show')).toEqual({
      name: 'policy',
      args: ['show']
    });

    expect(parseCommand('/policy activate 2')).toEqual({
      name: 'policy',
      args: ['activate', '2']
    });
  });

  it('returns null for plain dialogue', () => {
    expect(parseCommand('I move closer to the altar.')).toBeNull();
  });

  it('returns null for a bare slash command prefix', () => {
    expect(parseCommand('/')).toBeNull();
    expect(parseCommand('/   ')).toBeNull();
  });
});
