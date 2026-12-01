import { afterEach, describe, it } from 'vitest';
import { RecordGmResponseCommand } from '@storywarden/audit';
import { defined, expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext,
  type LiveSessionContext
} from '../../testing/live-session-context';
import { queueInfluence, sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { BeginSessionOpeningCommand } from './begin-session-opening.command';
import { BeginSessionWrapUpCommand } from './begin-session-wrap-up.command';
import { CompleteGmTurnCommand } from './complete-gm-turn.command';
import { OpenImplicitTurnCommand } from './open-implicit-turn.command';
import { RecordSessionOpeningCommand } from './record-session-opening.command';
import { OpenLiveSessionCommand, type LiveSessionGm } from './open-live-session.command';

afterEach(closeLiveSessionContexts);

/** The session opened again in a new application context on the same data, as a restart does. */
function reopen({ dataDir }: LiveSessionContext, gm: LiveSessionGm = 'external') {
  return openLiveSessionContext({ request: { gm }, dataDir });
}

/** The kinds of the session's events that close what an earlier process left in progress. */
function closingKinds({ storage, session }: LiveSessionContext) {
  return sessionEvents(storage, session.sessionId)
    .map(({ kind }) => kind)
    .filter((kind) => kind.endsWith('_abandoned'));
}

describe('CloseAbandonedProgressHandler', () => {
  it.each<LiveSessionGm>(['internal', 'external'])(
    'abandons a turn an earlier process began, when the session opens again with an %s GM',
    async (gm) => {
      const earlier = await openLiveSessionContext({ request: { gm } });
      const { turn } = await earlier.commandBus.execute(
        new BeginGmTurnCommand(earlier.session, 'I open the door.')
      );
      queueInfluence(earlier.storage, turn);
      const playerInput = defined(sessionEvents(earlier.storage, earlier.session.sessionId)[0]);

      const reopened = await reopen(earlier, gm);

      expect(reopened.storage.turns.get(turn.turnId)).toMatchObject({
        status: 'failed',
        playerInputEventId: playerInput.eventId,
        gmResponseEventId: null
      });
      expect(reopened.storage.narrative.pendingNarrativeInfluences.listByTurn(turn.turnId)).toEqual(
        []
      );
      expect(
        reopened.storage.eventLog.listOwnerAuditOfTurn(reopened.session.sessionId, turn.turnId)
      ).toEqual([
        expect.objectContaining({
          kind: 'turn_abandoned',
          payload: {
            sequence: 1,
            message: expect.stringContaining('stopped before the turn was completed')
          },
          visibility: 'owner_audit'
        })
      ]);
      expect(reopened.session.turn).toBeUndefined();
      await expect(
        reopened.commandBus.execute(new BeginGmTurnCommand(reopened.session, 'I try again.'))
      ).resolves.toMatchObject({ turn: { policyVersionId: 1 } });
    }
  );

  it('abandons an implicit turn an earlier process opened for an external GM', async () => {
    const earlier = await openLiveSessionContext({ request: { gm: 'external' } });
    const implicit = await earlier.commandBus.execute(
      new OpenImplicitTurnCommand(earlier.session, 'update_scene')
    );

    const reopened = await reopen(earlier);

    expect(reopened.storage.turns.get(implicit.turnId)).toMatchObject({
      status: 'failed',
      playerInputEventId: null
    });
    expect(
      reopened.storage.eventLog
        .listOwnerAuditOfTurn(reopened.session.sessionId, implicit.turnId)
        .map(({ kind }) => kind)
    ).toEqual(['implicit_turn_opened', 'turn_abandoned']);
  });

  it('keeps the influences of an abandoned turn that recorded its response, for the drain', async () => {
    const earlier = await openLiveSessionContext({ request: { gm: 'external' } });
    const { session, storage, commandBus } = earlier;
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I wait.'));
    queueInfluence(storage, turn);
    const gmResponseEventId = storage.eventLog.append(
      session.sessionId,
      'gm_response',
      { text: 'The omen fades.' },
      { visibility: 'public', turn }
    );
    await commandBus.execute(
      new RecordGmResponseCommand(session, { id: turn.turnId, gmResponseEventId })
    );

    const reopened = await reopen(earlier);

    expect(reopened.storage.turns.get(turn.turnId)).toMatchObject({
      status: 'failed',
      gmResponseEventId
    });
    expect(reopened.storage.narrative.pendingNarrativeInfluences.listByTurn(turn.turnId)).toEqual(
      []
    );
    expect(reopened.storage.explanations.listByTurn(turn.turnId)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        outcomeEventId: gmResponseEventId
      })
    ]);
  });

  it('closes an opening an earlier process began, once, and lets the session begin it again', async () => {
    const earlier = await openLiveSessionContext({ request: { gm: 'external' } });
    await earlier.commandBus.execute(
      new BeginSessionOpeningCommand(earlier.session, 'new_session')
    );
    const started = defined(
      sessionEvents(earlier.storage, earlier.session.sessionId).find(
        ({ kind }) => kind === 'session_opening_started'
      )
    );

    const reopened = await reopen(earlier);

    expect(sessionEvents(reopened.storage, reopened.session.sessionId).at(-1)).toMatchObject({
      kind: 'session_opening_abandoned',
      payload: {
        startedEventId: started.eventId,
        message: expect.stringContaining('stopped before the opening was recorded or failed')
      },
      visibility: 'owner_audit',
      turnId: null
    });
    await expect(
      reopened.commandBus.execute(new BeginSessionOpeningCommand(reopened.session, 'new_session'))
    ).resolves.toMatchObject({ kind: 'session_opening' });

    // Another process closes it too, even while the context that began it is still open: a live
    // session of another process looks the same as one whose process stopped.
    const later = await reopen(reopened);

    expect(closingKinds(later)).toEqual(['session_opening_abandoned', 'session_opening_abandoned']);

    // The context that began it still holds the step in memory, so it can still record it.
    await reopened.commandBus.execute(new RecordSessionOpeningCommand(reopened.session, 'Dawn.'));

    expect(
      sessionEvents(later.storage, later.session.sessionId)
        .map(({ kind }) => kind)
        .filter((kind) => kind.startsWith('session_opening_'))
        .slice(-3)
    ).toEqual([
      'session_opening_started',
      'session_opening_abandoned',
      'session_opening_completed'
    ]);
  });

  it('abandons a live turn of another process, whose completion then fails, and that process plays on', async () => {
    const first = await openLiveSessionContext({ request: { gm: 'external' } });
    const { turn } = await first.commandBus.execute(new BeginGmTurnCommand(first.session, 'Hi.'));

    await reopen(first);

    // The failed turn takes no GM response: the event log refuses it, and nothing is logged.
    await expect(
      first.commandBus.execute(new CompleteGmTurnCommand(first.session, 'Hello.'))
    ).rejects.toThrow(`Turn ${turn.turnId} has already failed`);
    expect(first.storage.turns.get(turn.turnId)?.status).toBe('failed');
    expect(
      sessionEvents(first.storage, first.session.sessionId).filter(
        ({ kind }) => kind === 'gm_response'
      )
    ).toEqual([]);
    expect(first.session.turn).toBeUndefined();
    await expect(
      first.commandBus.execute(new BeginGmTurnCommand(first.session, 'Hi again.'))
    ).resolves.toMatchObject({ turn: { policyVersionId: 1 } });
  });

  it('closes a wrap-up an earlier process began and keeps the session open', async () => {
    const earlier = await openLiveSessionContext({ request: { gm: 'external' } });
    await earlier.commandBus.execute(new BeginSessionWrapUpCommand(earlier.session));

    const reopened = await reopen(earlier);

    expect(sessionEvents(reopened.storage, reopened.session.sessionId).at(-1)).toMatchObject({
      kind: 'session_wrap_up_abandoned',
      payload: { message: expect.stringContaining('the session stays open') },
      visibility: 'owner_audit',
      turnId: null
    });
    expect(reopened.storage.campaign.sessions.get(reopened.session.sessionId)?.status).toBe('open');
    await expect(
      reopened.commandBus.execute(new BeginGmTurnCommand(reopened.session, 'One more thing.'))
    ).resolves.toMatchObject({ turn: { policyVersionId: 1 } });
  });

  it('closes nothing in a session whose turns and steps ended', async () => {
    const earlier = await openLiveSessionContext({ request: { gm: 'external' } });
    await earlier.commandBus.execute(new BeginGmTurnCommand(earlier.session, 'Hello?'));
    await earlier.commandBus.execute(new CompleteGmTurnCommand(earlier.session, 'Hello.'));

    const reopened = await reopen(earlier);

    expect(closingKinds(reopened)).toEqual([]);
    expect(reopened.storage.eventLog.listOwnerAudit(reopened.session.sessionId)).toEqual([]);
  });

  it('leaves what a live session of the same application context has in progress', async () => {
    const first = await openLiveSessionContext({ request: { gm: 'external' } });
    const { turn } = await first.commandBus.execute(new BeginGmTurnCommand(first.session, 'Hi.'));

    // The session opens again in the same context, as a second connection of one MCP host may.
    const second = await first.commandBus.execute(new OpenLiveSessionCommand({ gm: 'external' }));

    expect(first.storage.turns.get(turn.turnId)?.status).toBe('in_progress');
    expect(second.session.turn).toBeUndefined();
    await first.commandBus.execute(new CompleteGmTurnCommand(first.session, 'Hello.'));
    expect(first.storage.turns.get(turn.turnId)?.status).toBe('completed');
    expect(closingKinds(first)).toEqual([]);
  });
});
