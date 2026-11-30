import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createToolRegistry } from '@storywarden/core/mcp';
import { RollDiceCommand } from '../../application/commands/roll-dice.command';
import { RollDiceHandler } from '../../application/commands/roll-dice.handler';
import { closeChecks, openChecks } from '../../testing/checks-fixture';
import { checksSession as session } from '../../testing/checks-systems';
import { DiceTools } from './dice.tools';

afterEach(closeChecks);

/** The dice tools on the real command bus, whose rolls draw 42. */
async function setup() {
  const { moduleRef, commandBus, eventLog } = await openChecks([], () => null, [42]);

  return {
    moduleRef,
    eventLog,
    registry: createToolRegistry([new DiceTools(commandBus)], { turnContextAvailable: true }).bind(
      session
    )
  };
}

describe('dice tools', () => {
  it('registers its tools in declaration order, as tools that write', async () => {
    const { registry } = await setup();

    expect(registry.tools.map((tool) => [tool.name, tool.readOnly])).toEqual([
      ['roll_dice', false]
    ]);
  });

  it("dispatches the roll with the notation and the call's session, and returns it with its seed", async () => {
    const { registry, moduleRef, eventLog } = await setup();
    const execute = vi.spyOn(moduleRef.get(RollDiceHandler), 'execute');

    await expect(registry.execute('roll_dice', { notation: '2d6+1' })).resolves.toEqual({
      notation: '2d6+1',
      seed: 42,
      rolls: [3, 5],
      modifier: 1,
      total: 9
    });
    expect(execute).toHaveBeenCalledWith(new RollDiceCommand(session, '2d6+1'));
    expect(eventLog.events.map((event) => event.kind)).toEqual(['dice_rolled']);
  });

  it('takes no seed: one in the input is dropped, and the roll draws its own', async () => {
    const { registry, moduleRef } = await setup();
    const execute = vi.spyOn(moduleRef.get(RollDiceHandler), 'execute');

    await expect(registry.execute('roll_dice', { notation: '1d20', seed: 7 })).resolves.toEqual({
      notation: '1d20',
      seed: 42,
      rolls: [8],
      modifier: 0,
      total: 8
    });
    expect(execute).toHaveBeenCalledWith(new RollDiceCommand(session, '1d20'));
  });

  it('returns the refusal of notation it cannot roll unchanged', async () => {
    const { registry } = await setup();

    await expect(registry.execute('roll_dice', { notation: '2x6' })).rejects.toThrow(
      /^Unsupported dice notation: 2x6$/
    );
  });
});
