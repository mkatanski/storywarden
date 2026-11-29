import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { GetLifecycleContextHandler } from '../queries/get-lifecycle-context.handler';
import { NarrateOpeningCommand } from './narrate-opening.command';

afterEach(closeLiveSessionContexts);

describe('NarrateOpeningHandler', () => {
  it('logs the opening and the briefing, without a turn', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    scripted.queueRuns({ inputIncludes: ['Lifecycle kind: session_opening'], reply: 'Dawn.' });

    await expect(
      commandBus.execute(new NarrateOpeningCommand(session, 'new_session'))
    ).resolves.toEqual({ text: 'Dawn.' });
    expect(
      storage.eventLog
        .listRecent(session.sessionId, 10)
        .reverse()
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
  });

  it('logs a failed opening with its message and rethrows', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    scripted.queueRuns(() => {
      throw new Error('The GM is silent.');
    });

    await expect(commandBus.execute(new NarrateOpeningCommand(session, 'resume'))).rejects.toThrow(
      'The GM is silent.'
    );
    expect(
      storage.eventLog
        .listRecent(session.sessionId, 10)
        .reverse()
        .map(({ kind, payload }) => ({ kind, payload }))
    ).toEqual([
      { kind: 'session_opening_started', payload: { openingKind: 'resume' } },
      {
        kind: 'session_opening_failed',
        payload: { openingKind: 'resume', message: 'The GM is silent.' }
      }
    ]);
  });

  it('logs a failed opening and rethrows when the brief cannot be built, without narrating', async () => {
    const { app, commandBus, storage, session, scripted } = await openLiveSessionContext();
    vi.spyOn(app.get(GetLifecycleContextHandler), 'execute').mockRejectedValueOnce(
      new Error('The prompt file is gone.')
    );

    await expect(
      commandBus.execute(new NarrateOpeningCommand(session, 'new_session'))
    ).rejects.toThrow('The prompt file is gone.');
    expect(
      storage.eventLog
        .listRecent(session.sessionId, 10)
        .reverse()
        .map(({ kind, payload }) => ({ kind, payload }))
    ).toEqual([
      { kind: 'session_opening_started', payload: { openingKind: 'new_session' } },
      {
        kind: 'session_opening_failed',
        payload: { openingKind: 'new_session', message: 'The prompt file is gone.' }
      }
    ]);
    expect(scripted.inputs).toEqual([]);
  });
});
