import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { GetOpeningKindQuery } from '../queries/get-opening-kind.query';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { BeginSessionOpeningCommand } from './begin-session-opening.command';
import { BeginSessionWrapUpCommand } from './begin-session-wrap-up.command';
import { OpenImplicitTurnCommand } from './open-implicit-turn.command';
import { RecordSessionOpeningCommand } from './record-session-opening.command';

afterEach(closeLiveSessionContexts);

const notBegun = "The session's opening was not begun: begin it first";

describe('RecordSessionOpeningHandler', () => {
  it('logs the briefing and the completed opening of the kind it was begun with, outside any turn', async () => {
    const { commandBus, queryBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    await commandBus.execute(new BeginSessionOpeningCommand(session, 'resume'));
    // The GM's tool calls during the opening open an implicit turn, which the record ends.
    const implicit = await commandBus.execute(
      new OpenImplicitTurnCommand(session, 'update_scene_state')
    );

    await expect(
      commandBus.execute(new RecordSessionOpeningCommand(session, 'Dawn.'))
    ).resolves.toEqual({ text: 'Dawn.' });

    expect(
      sessionEvents(storage, session.sessionId)
        .filter(({ kind }) => kind.startsWith('session_'))
        .map(({ kind, payload, turnId }) => ({ kind, payload, turnId }))
    ).toEqual([
      { kind: 'session_opening_started', payload: { openingKind: 'resume' }, turnId: null },
      {
        kind: 'session_briefing_generated',
        payload: { openingKind: 'resume', text: 'Dawn.' },
        turnId: null
      },
      {
        kind: 'session_opening_completed',
        payload: { openingKind: 'resume', text: 'Dawn.' },
        turnId: null
      }
    ]);
    expect(storage.turns.get(implicit.turnId)?.status).toBe('completed');
    expect(session.turn).toBeUndefined();
    await expect(queryBus.execute(new GetOpeningKindQuery(session))).resolves.toBe('resume');
    // The record ended the opening: it records once, and a turn may begin.
    await expect(
      commandBus.execute(new RecordSessionOpeningCommand(session, 'Dawn again.'))
    ).rejects.toThrow(notBegun);
    await commandBus.execute(new BeginGmTurnCommand(session, 'I look around.'));
  });

  it('refuses without a begun opening, also while the wrap-up is begun, and logs nothing', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext();
    const record = () => commandBus.execute(new RecordSessionOpeningCommand(session, 'Dawn.'));

    await expect(record()).rejects.toThrow(notBegun);
    await commandBus.execute(new BeginSessionWrapUpCommand(session));
    await expect(record()).rejects.toThrow(notBegun);
    expect(sessionEvents(storage, session.sessionId).map(({ kind }) => kind)).toEqual([
      'session_wrap_up_started'
    ]);
  });

  it('refuses while a begun turn is in progress', async () => {
    const { commandBus, session } = await openLiveSessionContext();
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'));

    await expect(
      commandBus.execute(new RecordSessionOpeningCommand(session, 'Dawn.'))
    ).rejects.toThrow(`Turn ${turn.turnId} is still in progress: complete or fail it first`);
  });
});
