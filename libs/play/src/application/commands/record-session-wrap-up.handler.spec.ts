import { afterEach, describe, it } from 'vitest';
import { EndSessionCommand } from '@storywarden/campaigns';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { BeginSessionWrapUpCommand } from './begin-session-wrap-up.command';
import { OpenImplicitTurnCommand } from './open-implicit-turn.command';
import { RecordSessionWrapUpCommand } from './record-session-wrap-up.command';

afterEach(closeLiveSessionContexts);

describe('RecordSessionWrapUpHandler', () => {
  it('logs the completed wrap-up outside any turn, ends the implicit turn and closes the session', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    await commandBus.execute(new BeginSessionWrapUpCommand(session));
    const implicit = await commandBus.execute(new OpenImplicitTurnCommand(session, 'advance_time'));

    await expect(
      commandBus.execute(new RecordSessionWrapUpCommand(session, 'Night falls.'))
    ).resolves.toEqual({ kind: 'wrapped_up', wrapUp: { text: 'Night falls.' } });

    expect(sessionEvents(storage, session.sessionId).at(-1)).toMatchObject({
      kind: 'session_wrap_up_completed',
      payload: { text: 'Night falls.' },
      turnId: null
    });
    expect(storage.turns.get(implicit.turnId)?.status).toBe('completed');
    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('closed');
  });

  it('refuses without a begun wrap-up, and logs nothing', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();

    await expect(
      commandBus.execute(new RecordSessionWrapUpCommand(session, 'Night falls.'))
    ).rejects.toThrow("The session's wrap-up was not begun: begin it first");
    expect(sessionEvents(storage, session.sessionId)).toEqual([]);
    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('open');
  });

  it('refuses a session that ended since the wrap-up began, and logs nothing', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    await commandBus.execute(new BeginSessionWrapUpCommand(session));
    await commandBus.execute(new EndSessionCommand(session));

    await expect(
      commandBus.execute(new RecordSessionWrapUpCommand(session, 'Night falls.'))
    ).rejects.toThrow(`Session ${session.sessionId} has ended`);
    expect(sessionEvents(storage, session.sessionId).map(({ kind }) => kind)).toEqual([
      'session_wrap_up_started'
    ]);
  });

  it('refuses while a begun turn is in progress', async () => {
    const { commandBus, session } = await openLiveSessionContext();
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'));

    await expect(
      commandBus.execute(new RecordSessionWrapUpCommand(session, 'Night falls.'))
    ).rejects.toThrow(`Turn ${turn.turnId} is still in progress: complete or fail it first`);
  });
});
