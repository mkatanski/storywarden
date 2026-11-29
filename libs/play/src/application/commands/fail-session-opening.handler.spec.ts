import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { BeginSessionOpeningCommand } from './begin-session-opening.command';
import { FailSessionOpeningCommand } from './fail-session-opening.command';

afterEach(closeLiveSessionContexts);

describe('FailSessionOpeningHandler', () => {
  it('logs the failed opening of its begun kind and ends it, so the opening can begin again', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    await commandBus.execute(new BeginSessionOpeningCommand(session, 'resume'));

    await commandBus.execute(new FailSessionOpeningCommand(session, 'The GM is silent.'));

    expect(sessionEvents(storage, session.sessionId).at(-1)).toMatchObject({
      kind: 'session_opening_failed',
      payload: { openingKind: 'resume', message: 'The GM is silent.' },
      turnId: null
    });
    await commandBus.execute(new BeginSessionOpeningCommand(session, 'resume'));
  });

  it('refuses without a begun opening, and while a begun turn is in progress', async () => {
    const { commandBus, session } = await openLiveSessionContext();
    const fail = () => commandBus.execute(new FailSessionOpeningCommand(session, 'Silence.'));

    await expect(fail()).rejects.toThrow("The session's opening was not begun: begin it first");

    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'));

    await expect(fail()).rejects.toThrow(
      `Turn ${turn.turnId} is still in progress: complete or fail it first`
    );
  });
});
