import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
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
});
