import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { BeginSessionWrapUpCommand } from './begin-session-wrap-up.command';
import { EnsureTurnCommand } from './ensure-turn.command';
import { RecordSessionWrapUpCommand } from './record-session-wrap-up.command';

afterEach(closeLiveSessionContexts);

describe('RecordSessionWrapUpHandler', () => {
  it('logs the completed wrap-up outside any turn, ends the implicit turn and closes the session', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    await commandBus.execute(new BeginSessionWrapUpCommand(session));
    const implicit = await commandBus.execute(new EnsureTurnCommand(session, 'advance_time'));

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
});
