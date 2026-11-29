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

afterEach(closeLiveSessionContexts);

describe('BeginSessionWrapUpHandler', () => {
  it('logs that the wrap-up started, outside any turn, and returns its brief', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();

    const begun = await commandBus.execute(new BeginSessionWrapUpCommand(session));

    expect(begun).toMatchObject({
      kind: 'begun',
      brief: {
        kind: 'session_wrap_up',
        request: expect.stringContaining('Close the session, summarize what changed')
      }
    });
    expect(
      sessionEvents(storage, session.sessionId).map(({ kind, turnId }) => ({ kind, turnId }))
    ).toEqual([{ kind: 'session_wrap_up_started', turnId: null }]);
    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('open');
  });

  it('answers already_ended for a closed session, and writes nothing', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    await commandBus.execute(new EndSessionCommand(session));

    await expect(commandBus.execute(new BeginSessionWrapUpCommand(session))).resolves.toEqual({
      kind: 'already_ended'
    });
    expect(sessionEvents(storage, session.sessionId)).toEqual([]);
  });

  it('refuses while a begun turn is in progress', async () => {
    const { commandBus, session } = await openLiveSessionContext();
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'));

    await expect(commandBus.execute(new BeginSessionWrapUpCommand(session))).rejects.toThrow(
      `Turn ${turn.turnId} is still in progress: complete or fail it first`
    );
  });
});
