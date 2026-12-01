import { afterEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { buildGmContract } from '../live-session/gm/instructions';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { queueInfluence, rollDiceThroughTools, sessionEvents } from '../../testing/session-records';
import { GetTurnContextHandler } from '../queries/get-turn-context.handler';
import { EndSessionCommand } from '@storywarden/campaigns';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { BeginSessionOpeningCommand } from './begin-session-opening.command';
import { CompleteGmTurnCommand } from './complete-gm-turn.command';
import { OpenImplicitTurnCommand } from './open-implicit-turn.command';

afterEach(closeLiveSessionContexts);

describe('BeginGmTurnHandler', () => {
  it("begins the turn: logs the player's input in it, makes it the session's turn and returns its brief", async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();

    const { turn, brief } = await commandBus.execute(
      new BeginGmTurnCommand(session, 'I read the omen.')
    );

    const stored = defined(storage.turns.getLatestForSession(session.sessionId), 'turn');
    expect(turn).toEqual({ turnId: stored.id, policyVersionId: stored.policyVersionId });
    expect(stored.status).toBe('in_progress');
    expect(session.turn).toEqual(turn);
    expect(sessionEvents(storage, session.sessionId)).toEqual([
      expect.objectContaining({
        kind: 'player_input',
        payload: { text: 'I read the omen.' },
        turnId: turn.turnId
      })
    ]);
    expect(brief).toMatchObject({ kind: 'turn', request: 'I read the omen.' });
    expect(brief.instructions).toContain(buildGmContract());
    expect(brief.contextPacket.recentDialogue).toEqual(['Player: I read the omen.']);
    // Beginning a turn runs no GM: the caller narrates from the brief.
    expect(scripted.inputs).toEqual([]);
  });

  it('keeps the last exchanges in the brief, cut to 4 lines, however many tool events came between them', async () => {
    const context = await openLiveSessionContext({ request: { gm: 'external' } });
    const { commandBus, session } = context;
    const exchanges = [
      { input: 'I knock on the gate.', narration: 'A hatch slides open.' },
      { input: 'I show the seal.', narration: 'The gate creaks open.' }
    ];
    for (const { input, narration } of exchanges) {
      await commandBus.execute(new BeginGmTurnCommand(session, input));
      await rollDiceThroughTools(context, 9);
      await commandBus.execute(new CompleteGmTurnCommand(session, narration));
      await rollDiceThroughTools(context, 9);
    }

    const { brief } = await commandBus.execute(new BeginGmTurnCommand(session, 'I step through.'));

    // The context packet keeps the last 4 of the recent dialogue's 5 lines.
    expect(brief.contextPacket.recentDialogue).toEqual([
      'GM: A hatch slides open.',
      'Player: I show the seal.',
      'GM: The gate creaks open.',
      'Player: I step through.'
    ]);
  });

  it('refuses while a begun turn is in progress, and writes nothing', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'));

    await expect(commandBus.execute(new BeginGmTurnCommand(session, 'I run.'))).rejects.toThrow(
      `Turn ${turn.turnId} is still in progress: complete or fail it first`
    );
    expect(storage.turns.getLatestForSession(session.sessionId)?.id).toBe(turn.turnId);
    expect(sessionEvents(storage, session.sessionId)).toHaveLength(1);
    expect(session.turn).toEqual(turn);
  });

  it('refuses while the opening is begun, until the GM records or fails it', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    await commandBus.execute(new BeginSessionOpeningCommand(session, 'new_session'));

    await expect(commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'))).rejects.toThrow(
      "The session's opening is in progress: record or fail it first"
    );
    expect(storage.turns.getLatestForSession(session.sessionId)).toBeNull();
  });

  it('begins no turn in a session that ended', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    await commandBus.execute(new EndSessionCommand(session));

    await expect(commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'))).rejects.toThrow(
      `Cannot start turn for session ${session.sessionId}: the session has ended`
    );
    expect(storage.turns.getLatestForSession(session.sessionId)).toBeNull();
    expect(sessionEvents(storage, session.sessionId)).toEqual([]);
  });

  it('ends an implicit turn in progress, then begins the new turn', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    const implicit = await commandBus.execute(new OpenImplicitTurnCommand(session, 'roll_dice'));
    queueInfluence(storage, implicit);

    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'));

    expect(storage.turns.get(implicit.turnId)).toMatchObject({
      status: 'completed',
      playerInputEventId: null,
      gmResponseEventId: null
    });
    expect(storage.narrative.pendingNarrativeInfluences.listByTurn(implicit.turnId)).toEqual([]);
    expect(turn.turnId).not.toBe(implicit.turnId);
    expect(session.turn).toEqual(turn);
  });

  it('fails the turn when its brief cannot be built', async () => {
    const { app, commandBus, storage, session } = await openLiveSessionContext();
    vi.spyOn(app.get(GetTurnContextHandler), 'execute').mockRejectedValue(
      new Error('The module is gone.')
    );

    await expect(commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'))).rejects.toThrow(
      'The module is gone.'
    );
    expect(storage.turns.getLatestForSession(session.sessionId)).toMatchObject({
      status: 'failed',
      playerInputEventId: expect.any(Number)
    });
    expect(session.turn).toBeUndefined();
  });
});
