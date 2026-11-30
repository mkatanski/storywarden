import { afterEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents, sessionTurns } from '../../testing/session-records';
import { ExplainTurnQuery } from '../queries/explain-turn.query';
import { GetLifecycleContextHandler } from '../queries/get-lifecycle-context.handler';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { NarrateOpeningCommand } from './narrate-opening.command';

afterEach(closeLiveSessionContexts);

/** Ten minutes of game time, a combat change, which needs a turn. */
const tenMinutes = { unit: 'minute', amount: 10 };

/** The scene the opening sets, a change of the campaign's state. */
const dawnScene = {
  locationId: 'ford',
  title: 'The Ford at Dawn',
  summary: 'Mist lifts off the river.'
};

describe('NarrateOpeningHandler', () => {
  it('logs the opening and the briefing, without a turn', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    scripted.queueRuns({ inputIncludes: ['Lifecycle kind: session_opening'], reply: 'Dawn.' });

    await expect(
      commandBus.execute(new NarrateOpeningCommand(session, 'new_session'))
    ).resolves.toEqual({ text: 'Dawn.' });
    expect(
      storage.eventLog
        .listRecent(session.sessionId, 10)
        .reverse()
        .map(({ kind, payload, turnId }) => ({ kind, payload, turnId }))
    ).toEqual([
      { kind: 'session_opening_started', payload: { openingKind: 'new_session' }, turnId: null },
      {
        kind: 'session_briefing_generated',
        payload: { openingKind: 'new_session', text: 'Dawn.' },
        turnId: null
      },
      {
        kind: 'session_opening_completed',
        payload: { openingKind: 'new_session', text: 'Dawn.' },
        turnId: null
      }
    ]);
  });

  it('runs the tools the GM calls to write, a combat change among them, in one implicit turn that the recorded opening ends', async () => {
    const { commandBus, queryBus, storage, session, scripted } = await openLiveSessionContext();
    scripted.queueRuns({
      inputIncludes: ['Lifecycle kind: session_opening'],
      toolCalls: [
        { name: 'update_scene_state', arguments: dawnScene },
        { name: 'advance_time', arguments: tenMinutes }
      ],
      reply: 'Dawn.'
    });

    await expect(
      commandBus.execute(new NarrateOpeningCommand(session, 'new_session'))
    ).resolves.toEqual({ text: 'Dawn.' });

    const [implicit] = sessionTurns(storage, session.sessionId);
    const implicitId = defined(implicit, 'the implicit turn').id;
    expect(sessionTurns(storage, session.sessionId)).toEqual([
      { id: implicitId, status: 'completed', playerInputEventId: null, gmResponseEventId: null }
    ]);
    expect(session.turn).toBeUndefined();
    // The opening's own entries carry no turn; the GM's changes carry the implicit one.
    expect(
      sessionEvents(storage, session.sessionId).map(({ kind, turnId }) => [kind, turnId])
    ).toEqual([
      ['session_opening_started', null],
      ['implicit_turn_opened', implicitId],
      ['scene_updated', implicitId],
      ['progression_committed', implicitId],
      ['session_briefing_generated', null],
      ['session_opening_completed', null]
    ]);

    // /explain-turn shows the implicit turn: no input, no response, and the tool that opened it.
    const dossier = defined(await queryBus.execute(new ExplainTurnQuery(session, 'latest')));
    expect(dossier).toMatchObject({
      turnId: implicitId,
      playerInputEventId: null,
      gmResponseEventId: null
    });
    expect(dossier.audit).toEqual([
      expect.objectContaining({
        kind: 'implicit_turn_opened',
        payload: { tool: 'update_scene_state' },
        visibility: 'owner_audit'
      })
    ]);
  });

  it('opens one implicit turn for the tools the GM calls at once', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    scripted.queueRuns(async ({ callTool }) => {
      await Promise.all([
        callTool('advance_time', tenMinutes),
        callTool('update_scene_state', dawnScene),
        callTool('get_scene_state', {})
      ]);
      return 'Dawn.';
    });

    await commandBus.execute(new NarrateOpeningCommand(session, 'new_session'));

    const turns = sessionTurns(storage, session.sessionId);
    const implicitId = defined(turns[0], 'the implicit turn').id;
    expect(turns).toEqual([expect.objectContaining({ id: implicitId, status: 'completed' })]);
    expect(
      sessionEvents(storage, session.sessionId)
        .filter(({ kind }) => !kind.startsWith('session_'))
        .map(({ kind, turnId }) => [kind, turnId])
    ).toEqual([
      ['implicit_turn_opened', implicitId],
      ['progression_committed', implicitId],
      ['scene_updated', implicitId]
    ]);
  });

  it('opens no turn for tools the GM only reads with', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    scripted.queueRuns({
      toolCalls: [
        { name: 'get_scene_state', arguments: {} },
        { name: 'get_cadence_state', arguments: {} }
      ],
      reply: 'Dawn.'
    });

    await commandBus.execute(new NarrateOpeningCommand(session, 'new_session'));

    expect(sessionTurns(storage, session.sessionId)).toEqual([]);
    expect(scripted.toolCalls.map(({ name }) => name)).toEqual([
      'get_scene_state',
      'get_cadence_state'
    ]);
  });

  it('logs a failed opening with its message and rethrows', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    scripted.queueRuns(() => {
      throw new Error('The GM is silent.');
    });

    await expect(commandBus.execute(new NarrateOpeningCommand(session, 'resume'))).rejects.toThrow(
      'The GM is silent.'
    );
    expect(
      storage.eventLog
        .listRecent(session.sessionId, 10)
        .reverse()
        .map(({ kind, payload }) => ({ kind, payload }))
    ).toEqual([
      { kind: 'session_opening_started', payload: { openingKind: 'resume' } },
      {
        kind: 'session_opening_failed',
        payload: { openingKind: 'resume', message: 'The GM is silent.' }
      }
    ]);
  });

  it('ends the implicit turn of a failed opening, so the next turn can begin', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    scripted.queueRuns(async ({ callTool }) => {
      await callTool('advance_time', tenMinutes);
      throw new Error('The GM is silent.');
    });

    await expect(commandBus.execute(new NarrateOpeningCommand(session, 'resume'))).rejects.toThrow(
      'The GM is silent.'
    );

    const implicitId = defined(sessionTurns(storage, session.sessionId)[0], 'the turn').id;
    expect(sessionTurns(storage, session.sessionId)).toEqual([
      expect.objectContaining({ id: implicitId, status: 'completed' })
    ]);
    expect(
      sessionEvents(storage, session.sessionId).map(({ kind, turnId }) => [kind, turnId])
    ).toEqual([
      ['session_opening_started', null],
      ['implicit_turn_opened', implicitId],
      ['progression_committed', implicitId],
      ['session_opening_failed', null]
    ]);
    expect(session.turn).toBeUndefined();

    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I cross.'));
    expect(session.turn).toEqual(turn);
  });

  it('logs a failed opening and rethrows when the brief cannot be built, without narrating', async () => {
    const { app, commandBus, storage, session, scripted } = await openLiveSessionContext();
    vi.spyOn(app.get(GetLifecycleContextHandler), 'execute').mockRejectedValueOnce(
      new Error('The prompt file is gone.')
    );

    await expect(
      commandBus.execute(new NarrateOpeningCommand(session, 'new_session'))
    ).rejects.toThrow('The prompt file is gone.');
    expect(
      storage.eventLog
        .listRecent(session.sessionId, 10)
        .reverse()
        .map(({ kind, payload }) => ({ kind, payload }))
    ).toEqual([
      { kind: 'session_opening_started', payload: { openingKind: 'new_session' } },
      {
        kind: 'session_opening_failed',
        payload: { openingKind: 'new_session', message: 'The prompt file is gone.' }
      }
    ]);
    expect(scripted.inputs).toEqual([]);
  });
});
