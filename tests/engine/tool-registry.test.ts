import { describe, expect, it } from 'vitest';
import * as z from 'zod';
import { bridgeToolRegistries } from '../../src/engine/tool-registry.js';
import type { ToolRegistry } from '../../src/tools/registry.js';

describe('bridgeToolRegistries', () => {
  const next: ToolRegistry = {
    tools: [
      {
        name: 'migrated_tool',
        description: 'Already in the tool table.',
        input: z.object({}),
        output: z.object({}),
        invoke: () => Promise.resolve({ from: 'next' })
      }
    ],
    execute: (name, input) => Promise.resolve({ from: 'next', name, input })
  };
  const legacy = {
    execute: (name: string, input: Record<string, unknown>) =>
      Promise.resolve({ from: 'legacy', name, input })
  };

  it('lists only the tools of the new registry', () => {
    expect(bridgeToolRegistries(next, legacy).tools).toBe(next.tools);
  });

  it('routes migrated tools to the new registry and the rest to the legacy one', async () => {
    const bridge = bridgeToolRegistries(next, legacy);

    await expect(bridge.execute('migrated_tool', { a: 1 })).resolves.toEqual({
      from: 'next',
      name: 'migrated_tool',
      input: { a: 1 }
    });
    await expect(bridge.execute('roll_dice', { notation: 'd6' })).resolves.toEqual({
      from: 'legacy',
      name: 'roll_dice',
      input: { notation: 'd6' }
    });
  });

  it('rejects non-object input for legacy tools', async () => {
    const bridge = bridgeToolRegistries(next, legacy);

    await expect(bridge.execute('roll_dice', 'd6')).rejects.toThrow(
      'Invalid arguments for tool roll_dice: expected an object'
    );
    await expect(bridge.execute('roll_dice', ['d6'])).rejects.toThrow(
      'Invalid arguments for tool roll_dice: expected an object'
    );
  });
});
