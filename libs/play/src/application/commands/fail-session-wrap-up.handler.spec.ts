import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { BeginSessionWrapUpCommand } from './begin-session-wrap-up.command';
import { FailSessionWrapUpCommand } from './fail-session-wrap-up.command';

afterEach(closeLiveSessionContexts);

describe('FailSessionWrapUpHandler', () => {
  it('logs the failed wrap-up and ends the session all the same', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    await commandBus.execute(new BeginSessionWrapUpCommand(session));

    await commandBus.execute(new FailSessionWrapUpCommand(session, 'The GM is silent.'));

    expect(sessionEvents(storage, session.sessionId).at(-1)).toMatchObject({
      kind: 'session_wrap_up_failed',
      payload: { message: 'The GM is silent.' },
      turnId: null
    });
    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('closed');
  });

  it('refuses without a begun wrap-up, and while a begun turn is in progress', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    const fail = () => commandBus.execute(new FailSessionWrapUpCommand(session, 'Silence.'));

    await expect(fail()).rejects.toThrow("The session's wrap-up was not begun: begin it first");

    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'));

    await expect(fail()).rejects.toThrow(
      `Turn ${turn.turnId} is still in progress: complete or fail it first`
    );
    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('open');
  });
});
