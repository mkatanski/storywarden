import { describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { diceTools } from '../../src/tools/dice.js';
import { createToolRegistry } from '../../src/tools/registry.js';
import { createFakeToolContext } from './support/fake-tool-context.js';

describe('dice tools', () => {
  it('rolls deterministically', async () => {
    const registry = createToolRegistry(createFakeToolContext(), diceTools);

    await expect(registry.execute('roll_dice', { notation: '2d6+1', seed: 42 })).resolves.toEqual({
      notation: '2d6+1',
      rolls: [3, 5],
      modifier: 1,
      total: 9
    });
  });

  it('rejects a fractional seed', async () => {
    const registry = createToolRegistry(createFakeToolContext(), diceTools);

    await expect(registry.execute('roll_dice', { notation: '1d20', seed: 1.5 })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool roll_dice: /
    );
  });
});
