import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { queueInfluence, sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { OpenImplicitTurnCommand } from './open-implicit-turn.command';
import { FailGmTurnCommand } from './fail-gm-turn.command';

afterEach(closeLiveSessionContexts);

describe('FailGmTurnHandler', () => {
  it("fails the begun turn with its player's input and discards its pending influences", async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'Hello?'));
    queueInfluence(storage, turn);

    await commandBus.execute(new FailGmTurnCommand(session));

    expect(storage.turns.get(turn.turnId)).toMatchObject({
      status: 'failed',
      playerInputEventId: sessionEvents(storage, session.sessionId)[0]?.eventId,
      gmResponseEventId: null
    });
    expect(storage.narrative.pendingNarrativeInfluences.listByTurn(turn.turnId)).toEqual([]);
    expect(session.turn).toBeUndefined();
  });

  it('fails an implicit turn', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    const implicit = await commandBus.execute(new OpenImplicitTurnCommand(session, 'roll_dice'));

    await commandBus.execute(new FailGmTurnCommand(session));

    expect(storage.turns.get(implicit.turnId)).toMatchObject({
      status: 'failed',
      playerInputEventId: null
    });
    expect(session.turn).toBeUndefined();
  });

  it('fails only the turn it names, and refuses while another one is in progress', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'Hello?'));

    await expect(commandBus.execute(new FailGmTurnCommand(session, 'turn-gone'))).rejects.toThrow(
      'Turn turn-gone is not in progress'
    );
    expect(storage.turns.get(turn.turnId)?.status).toBe('in_progress');
    expect(session.turn).toEqual(turn);

    await commandBus.execute(new FailGmTurnCommand(session, turn.turnId));

    expect(storage.turns.get(turn.turnId)?.status).toBe('failed');
  });

  it('refuses when no turn is in progress', async () => {
    const { commandBus, session } = await openLiveSessionContext();

    await expect(commandBus.execute(new FailGmTurnCommand(session))).rejects.toThrow(
      'No turn is in progress'
    );
  });
});
