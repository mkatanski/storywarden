import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { GetOpeningKindQuery } from '../queries/get-opening-kind.query';
import { BeginSessionOpeningCommand } from './begin-session-opening.command';
import { EnsureTurnCommand } from './ensure-turn.command';
import { RecordSessionOpeningCommand } from './record-session-opening.command';

afterEach(closeLiveSessionContexts);

describe('RecordSessionOpeningHandler', () => {
  it('logs the briefing and the completed opening, outside any turn, so the session resumes next', async () => {
    const { commandBus, queryBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    await commandBus.execute(new BeginSessionOpeningCommand(session, 'new_session'));
    // The GM's tool calls during the opening open an implicit turn, which the record ends.
    const implicit = await commandBus.execute(new EnsureTurnCommand(session, 'update_scene_state'));

    await expect(
      commandBus.execute(new RecordSessionOpeningCommand(session, 'new_session', 'Dawn.'))
    ).resolves.toEqual({ text: 'Dawn.' });

    expect(
      sessionEvents(storage, session.sessionId)
        .filter(({ kind }) => kind.startsWith('session_'))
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
    expect(storage.turns.get(implicit.turnId)?.status).toBe('completed');
    expect(session.turn).toBeUndefined();
    await expect(queryBus.execute(new GetOpeningKindQuery(session))).resolves.toBe('resume');
  });
});
