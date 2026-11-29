import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { GetLifecycleContextHandler } from '../queries/get-lifecycle-context.handler';
import { WrapUpSessionCommand } from './wrap-up-session.command';

afterEach(closeLiveSessionContexts);

describe('WrapUpSessionHandler', () => {
  it('fails for a session whose row is gone, and narrates nothing', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    storage.db.prepare('DELETE FROM sessions WHERE id = ?').run(session.sessionId);

    await expect(commandBus.execute(new WrapUpSessionCommand(session))).rejects.toThrow(
      `Missing session: ${session.sessionId}`
    );
    expect(scripted.inputs).toEqual([]);
  });

  it('ends the session and reports wrap_up_failed when the brief cannot be built, without narrating', async () => {
    const { app, commandBus, storage, session, scripted } = await openLiveSessionContext();
    vi.spyOn(app.get(GetLifecycleContextHandler), 'execute').mockRejectedValueOnce(
      new Error('The policy file is broken.')
    );

    await expect(commandBus.execute(new WrapUpSessionCommand(session))).resolves.toEqual({
      kind: 'wrap_up_failed',
      message: 'The policy file is broken.'
    });
    expect(sessionEvents(storage, session.sessionId).map(({ kind }) => kind)).toEqual([
      'session_wrap_up_started',
      'session_wrap_up_failed'
    ]);
    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('closed');
    expect(scripted.inputs).toEqual([]);
    // The session ended once: a second wrap-up answers already_ended.
    await expect(commandBus.execute(new WrapUpSessionCommand(session))).resolves.toEqual({
      kind: 'already_ended'
    });
  });
});
