import { describe, it } from 'vitest';
import type { SessionContext } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import { DiceTools } from './dice.tools';
import { createToolRegistry } from '@storywarden/core/mcp';

/** Any session: the dice read nothing from it. */
const session: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1'
};

function setup() {
  return {
    registry: createToolRegistry([new DiceTools()], { turnContextAvailable: true }).forSession(
      session
    )
  };
}

describe('dice tools', () => {
  it('registers its tools in declaration order', () => {
    expect(setup().registry.tools.map((tool) => tool.name)).toEqual(['roll_dice']);
  });

  it('rolls deterministically', async () => {
    const { registry } = setup();

    await expect(registry.execute('roll_dice', { notation: '2d6+1', seed: 42 })).resolves.toEqual({
      notation: '2d6+1',
      rolls: [3, 5],
      modifier: 1,
      total: 9
    });
  });

  it('rejects a fractional seed', async () => {
    const { registry } = setup();

    await expect(registry.execute('roll_dice', { notation: '1d20', seed: 1.5 })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool roll_dice: /
    );
  });
});
