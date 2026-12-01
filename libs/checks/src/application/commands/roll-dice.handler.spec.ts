import { afterEach, describe, expect, it } from 'vitest';
import type { SessionContext } from '@storywarden/shared/domain';
import { closeChecks, openChecks } from '../../testing/checks-fixture';
import { checksCampaign, checksSession } from '../../testing/checks-systems';
import { RollDiceCommand } from './roll-dice.command';
import { RollDiceHandler } from './roll-dice.handler';

afterEach(closeChecks);

/** The checks context with no profiles and no subjects: a free roll reads neither. */
function openDice(diceSeeds: readonly number[]) {
  return openChecks([], () => null, diceSeeds);
}

describe('RollDiceHandler', () => {
  it("rolls from the seed it draws and logs the roll, seed and algorithm included, in the session's turn", async () => {
    const { moduleRef, eventLog, published } = await openDice([42]);

    const roll = await moduleRef
      .get(RollDiceHandler)
      .execute(new RollDiceCommand(checksSession, '2d6+1'));

    expect(roll).toEqual({
      notation: '2d6+1',
      seed: 42,
      rollAlgorithm: 2,
      rolls: [4, 6],
      modifier: 1,
      total: 11
    });
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'dice_rolled',
        payload: roll,
        visibility: 'owner_audit',
        turn: { turnId: 'turn-1', policyVersionId: 1 }
      }
    ]);
    expect(published).toEqual([]);
  });

  it('rolls notation written with spaces, as the compendium writes it, and logs it without them', async () => {
    const { commandBus, eventLog } = await openDice([42]);

    const roll = await commandBus.execute(new RollDiceCommand(checksSession, ' 1d6 + 2 '));

    expect(roll).toEqual({
      notation: '1d6+2',
      seed: 42,
      rollAlgorithm: 2,
      rolls: [4],
      modifier: 2,
      total: 6
    });
    expect(eventLog.events.map((event) => event.payload)).toEqual([roll]);
  });

  it('draws a seed for each roll, so a reroll is a new roll with an entry of its own', async () => {
    const { commandBus, eventLog } = await openDice([42, 11]);

    const first = await commandBus.execute(new RollDiceCommand(checksSession, '1d20'));
    const second = await commandBus.execute(new RollDiceCommand(checksSession, '1d20'));

    expect([first, second]).toEqual([
      { notation: '1d20', seed: 42, rollAlgorithm: 2, rolls: [6], modifier: 0, total: 6 },
      { notation: '1d20', seed: 11, rollAlgorithm: 2, rolls: [9], modifier: 0, total: 9 }
    ]);
    expect(eventLog.events.map((event) => event.payload)).toEqual([first, second]);
  });

  it('logs no turn for a session without one', async () => {
    const { commandBus, eventLog } = await openDice([7]);
    const session: SessionContext = { ...checksCampaign, sessionId: 'session-1' };

    await commandBus.execute(new RollDiceCommand(session, '1d20'));

    expect(eventLog.events.map((event) => event.turn)).toEqual([undefined]);
  });

  it('refuses notation it cannot roll before it draws a seed, and logs nothing', async () => {
    // No seed to draw: drawing one would fail with another message.
    const { commandBus, eventLog } = await openDice([]);

    await expect(commandBus.execute(new RollDiceCommand(checksSession, 'd20'))).rejects.toThrow(
      /^Unsupported dice notation: d20$/
    );
    expect(eventLog.events).toEqual([]);
  });

  it('refuses notation outside the limits before it draws a seed, and logs nothing', async () => {
    // No seed to draw: drawing one would fail with another message.
    const { commandBus, eventLog } = await openDice([]);

    for (const notation of ['0d6', '101d6', '1d1', '1d1001', '1d6+1001', '1000000000d6']) {
      await expect(
        commandBus.execute(new RollDiceCommand(checksSession, notation))
      ).rejects.toThrow(`Dice notation ${notation} is out of limits: `);
    }
    expect(eventLog.events).toEqual([]);
  });
});
