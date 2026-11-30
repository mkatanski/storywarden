import { afterEach, describe, it, vi } from 'vitest';
import { EndSessionCommand } from '@storywarden/campaigns';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { GetLifecycleContextHandler } from '../queries/get-lifecycle-context.handler';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { BeginSessionOpeningCommand } from './begin-session-opening.command';
import { OpenImplicitTurnCommand } from './open-implicit-turn.command';

afterEach(closeLiveSessionContexts);

describe('BeginSessionOpeningHandler', () => {
  it('logs that the opening started, outside any turn, and returns its brief', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();

    const brief = await commandBus.execute(new BeginSessionOpeningCommand(session, 'new_session'));

    expect(brief).toMatchObject({
      kind: 'session_opening',
      request: 'Open the next session of the campaign and set the immediate situation.'
    });
    expect(brief.instructions).toContain('Opening kind: new_session');
    expect(
      sessionEvents(storage, session.sessionId).map(({ kind, payload, turnId }) => ({
        kind,
        payload,
        turnId
      }))
    ).toEqual([
      { kind: 'session_opening_started', payload: { openingKind: 'new_session' }, turnId: null }
    ]);
    expect(scripted.inputs).toEqual([]);
  });

  it('logs the failure of a brief that cannot be built, begins no step, and rejects', async () => {
    const { app, commandBus, storage, session } = await openLiveSessionContext();
    vi.spyOn(app.get(GetLifecycleContextHandler), 'execute').mockRejectedValueOnce(
      new Error('The prompt file is gone.')
    );

    await expect(
      commandBus.execute(new BeginSessionOpeningCommand(session, 'resume'))
    ).rejects.toThrow('The prompt file is gone.');
    expect(
      sessionEvents(storage, session.sessionId).map(({ kind, payload }) => ({ kind, payload }))
    ).toEqual([
      { kind: 'session_opening_started', payload: { openingKind: 'resume' } },
      {
        kind: 'session_opening_failed',
        payload: { openingKind: 'resume', message: 'The prompt file is gone.' }
      }
    ]);
    // No step was begun, so the opening can begin again.
    await commandBus.execute(new BeginSessionOpeningCommand(session, 'resume'));
  });

  it('ends an implicit turn in progress first', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    const implicit = await commandBus.execute(
      new OpenImplicitTurnCommand(session, 'get_scene_state')
    );

    await commandBus.execute(new BeginSessionOpeningCommand(session, 'resume'));

    expect(storage.turns.get(implicit.turnId)?.status).toBe('completed');
    expect(session.turn).toBeUndefined();
  });

  it('refuses while a step of the opening or the wrap-up is begun', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    await commandBus.execute(new BeginSessionOpeningCommand(session, 'new_session'));

    await expect(
      commandBus.execute(new BeginSessionOpeningCommand(session, 'resume'))
    ).rejects.toThrow("The session's opening is in progress: record or fail it first");
    expect(sessionEvents(storage, session.sessionId).map(({ kind }) => kind)).toEqual([
      'session_opening_started'
    ]);
  });

  it('refuses while a begun turn is in progress, and logs nothing', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'));

    await expect(
      commandBus.execute(new BeginSessionOpeningCommand(session, 'resume'))
    ).rejects.toThrow(`Turn ${turn.turnId} is still in progress: complete or fail it first`);
    expect(sessionEvents(storage, session.sessionId).map(({ kind }) => kind)).toEqual([
      'player_input'
    ]);
  });

  it('begins no opening in a session that ended, and logs nothing', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    await commandBus.execute(new EndSessionCommand(session));

    await expect(
      commandBus.execute(new BeginSessionOpeningCommand(session, 'new_session'))
    ).rejects.toThrow(`Session ${session.sessionId} has ended`);
    expect(sessionEvents(storage, session.sessionId)).toEqual([]);
  });
});
