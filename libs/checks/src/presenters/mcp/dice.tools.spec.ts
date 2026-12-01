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
    const roll = { notation: '2d6+1', seed: 42, rolls: [4, 6], modifier: 1, total: 11 };

    await expect(registry.execute('roll_dice', { notation: '2d6+1' })).resolves.toEqual(roll);
    expect(execute).toHaveBeenCalledWith(new RollDiceCommand(session, '2d6+1'));
    // The stored roll keeps the version of the algorithm that rolled it, which the result leaves
    // out: the owner audit lists it, and the tool's output schema stays as it was.
    expect(eventLog.events.map((event) => [event.kind, event.payload])).toEqual([
      ['dice_rolled', { ...roll, rollAlgorithm: 2 }]
    ]);
  });

  it('rolls 1d6 + 2 as the compendium writes it, and returns and logs it as 1d6+2', async () => {
    const { registry, moduleRef, eventLog } = await setup();
    const execute = vi.spyOn(moduleRef.get(RollDiceHandler), 'execute');

    const roll = { notation: '1d6+2', seed: 42, rolls: [4], modifier: 2, total: 6 };

    await expect(registry.execute('roll_dice', { notation: '1d6 + 2' })).resolves.toEqual(roll);
    expect(execute).toHaveBeenCalledWith(new RollDiceCommand(session, '1d6 + 2'));
    expect(eventLog.events.map((event) => [event.kind, event.payload])).toEqual([
      ['dice_rolled', { ...roll, rollAlgorithm: 2 }]
    ]);
  });

  it('takes no seed: one in the input is dropped, and the roll draws its own', async () => {
    const { registry, moduleRef } = await setup();
    const execute = vi.spyOn(moduleRef.get(RollDiceHandler), 'execute');

    // Seed 1 would roll a natural 13; the roll draws 42, a natural 6.
    await expect(registry.execute('roll_dice', { notation: '1d20', seed: 1 })).resolves.toEqual({
      notation: '1d20',
      seed: 42,
      rolls: [6],
      modifier: 0,
      total: 6
    });
    expect(execute).toHaveBeenCalledWith(new RollDiceCommand(session, '1d20'));
  });

  it("states the domain's limits of the notation in its description", async () => {
    const { registry } = await setup();

    expect(registry.tools.map((tool) => tool.description)).toEqual([
      'Roll dice in NdM notation with an optional flat modifier, such as 2d6+1; spaces around ' +
        'the sign are allowed, as in 2d6 + 1. It takes 1 to 100 dice, 2 to 1000 faces and a ' +
        'modifier from -1000 to +1000. Storywarden draws the seed and logs the roll.'
    ]);
  });

  it('returns the refusal of notation it cannot roll unchanged', async () => {
    const { registry } = await setup();

    await expect(registry.execute('roll_dice', { notation: '2x6' })).rejects.toThrow(
      /^Unsupported dice notation: 2x6$/
    );
  });

  it('returns the refusal of notation outside the limits unchanged, and logs nothing', async () => {
    const { registry, eventLog } = await setup();

    await expect(registry.execute('roll_dice', { notation: '101d6' })).rejects.toThrow(
      /^Dice notation 101d6 is out of limits: the number of dice is 101, not 1 to 100\. Use 1 to 100 dice, 2 to 1000 faces and a modifier from -1000 to \+1000\.$/
    );
    expect(eventLog.events).toEqual([]);
  });
});
