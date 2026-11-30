import { afterEach, describe, it } from 'vitest';
import type { TurnMetadata } from '@storywarden/shared/domain';
import { defined, expect } from '@storywarden/shared/testing';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import type { PlayStorage } from '../../testing/play-storage';
import { sessionTurns } from '../../testing/session-records';
import { PlayTurnCommand } from './play-turn.command';
import { PlayTurnHandler } from './play-turn.handler';

afterEach(closeLiveSessionContexts);

/** Queues a pending influence of the turn in progress, as `record_narrative_influence` does. */
function enqueueInfluence(storage: PlayStorage, sessionId: string, policyVersionOffset = 0) {
  const turn = defined(storage.turns.getLatestForSession(sessionId), 'turn in progress');

  storage.narrative.pendingNarrativeInfluences.enqueue({
    explanationRef: 'influence-1',
    turnId: turn.id,
    policyVersionId: turn.policyVersionId + policyVersionOffset,
    stateIds: ['thread-1'],
    visibility: 'public',
    summary: 'The omen steers the party.'
  });

  return turn.id;
}

/** The kinds of the session's events, oldest first. */
function eventKinds(storage: PlayStorage, sessionId: string) {
  return storage.eventLog
    .listRecent(sessionId, 50)
    .reverse()
    .map((event) => event.kind);
}

describe('PlayTurnHandler', () => {
  it('plays the turn in order, with the turn active while the GM runs, and completes it', async () => {
    const context = await openLiveSessionContext();
    const { commandBus, storage, session, scripted, app } = context;
    const turnsSeen: (TurnMetadata | undefined)[] = [];
    scripted.queueRuns(() => {
      turnsSeen.push(session.turn);
      enqueueInfluence(storage, session.sessionId);
      return 'The omen glows.';
    });

    await expect(
      commandBus.execute(new PlayTurnCommand(session, 'I read the omen.'))
    ).resolves.toEqual({ text: 'The omen glows.' });

    const turn = defined(storage.turns.getLatestForSession(session.sessionId), 'turn');
    const events = storage.eventLog.listRecent(session.sessionId, 50).reverse();
    const gmResponse = defined(
      events.find((event) => event.kind === 'gm_response'),
      'response'
    );

    expect(turnsSeen).toEqual([{ turnId: turn.id, policyVersionId: turn.policyVersionId }]);
    expect(session.turn).toBeUndefined();
    expect(app.get(LiveSessionRuntimes).turnOf(session)).toBeUndefined();
    expect(eventKinds(storage, session.sessionId)).toEqual([
      'player_input',
      'gm_response',
      'narrative_influence_recorded'
    ]);
    expect(events.at(-1)).toMatchObject({
      payload: expect.objectContaining({ outcomeEventId: gmResponse.eventId }),
      turnId: turn.id
    });
    expect(turn).toMatchObject({
      status: 'completed',
      playerInputEventId: events[0]?.eventId,
      gmResponseEventId: gmResponse.eventId
    });
    expect(storage.narrative.pendingNarrativeInfluences.listByTurn(turn.id)).toEqual([]);
    expect(storage.campaign.sessions.get(session.sessionId)?.recap).toBe(
      'Player: I read the omen.\nGM: The omen glows.'
    );
  });

  it('runs the tools the GM calls at once in the turn it began, one after another, and opens no implicit turn', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    scripted.queueRuns(async ({ callTool }) => {
      await Promise.all([
        callTool('update_scene_state', {
          locationId: 'ford',
          title: 'The Ford',
          summary: 'The river runs high.'
        }),
        callTool('advance_time', { unit: 'minute', amount: 10 }),
        callTool('get_scene_state', {}),
        callTool('register_narrative_ref', {
          refKind: 'npc',
          refId: 'ferryman',
          displayName: 'The Ferryman'
        })
      ]);
      return 'You wait by the water.';
    });

    await expect(commandBus.execute(new PlayTurnCommand(session, 'I wait.'))).resolves.toEqual({
      text: 'You wait by the water.'
    });

    const turn = defined(storage.turns.getLatestForSession(session.sessionId), 'turn');
    expect(sessionTurns(storage, session.sessionId)).toEqual([
      expect.objectContaining({ id: turn.id, status: 'completed' })
    ]);
    expect(
      storage.eventLog
        .listRecent(session.sessionId, 50)
        .reverse()
        .map(({ kind, turnId }) => [kind, turnId])
    ).toEqual([
      ['player_input', turn.id],
      ['scene_updated', turn.id],
      ['progression_committed', turn.id],
      ['narrative_ref_registered', turn.id],
      ['gm_response', turn.id]
    ]);
    expect(scripted.toolCalls.map(({ name }) => name)).toEqual([
      'update_scene_state',
      'advance_time',
      'get_scene_state',
      'register_narrative_ref'
    ]);
  });

  it('fails a turn whose GM fails, links its player input and discards its pending influences', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    let turnId = '';
    scripted.queueRuns(() => {
      turnId = enqueueInfluence(storage, session.sessionId);
      throw new Error('The GM stumbled.');
    });

    await expect(commandBus.execute(new PlayTurnCommand(session, 'Hello?'))).rejects.toThrow(
      'The GM stumbled.'
    );

    expect(storage.turns.getLatestForSession(session.sessionId)).toMatchObject({
      id: turnId,
      status: 'failed',
      playerInputEventId: expect.any(Number),
      gmResponseEventId: null
    });
    expect(storage.narrative.pendingNarrativeInfluences.listByTurn(turnId)).toEqual([]);
    expect(session.turn).toBeUndefined();
    expect(storage.campaign.sessions.get(session.sessionId)?.recap).toBe('');
  });

  it('fails a turn whose influences cannot be finalized after its response, and keeps them pending', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    let turnId = '';
    scripted.queueRuns(() => {
      turnId = enqueueInfluence(storage, session.sessionId, 1);
      return 'The omen fades.';
    });

    await expect(commandBus.execute(new PlayTurnCommand(session, 'I wait.'))).rejects.toThrow(
      'Cannot finalize pending narrative influence'
    );

    expect(storage.turns.getLatestForSession(session.sessionId)).toMatchObject({
      status: 'failed',
      playerInputEventId: expect.any(Number),
      gmResponseEventId: expect.any(Number)
    });
    // A turn with a response keeps its influences, which the next session opening drains.
    expect(storage.narrative.pendingNarrativeInfluences.listByTurn(turnId)).toHaveLength(1);
    expect(storage.campaign.sessions.get(session.sessionId)?.recap).toBe('');
  });

  it('refuses a session value that no live session opened, before it writes anything', async () => {
    const { app, storage, session } = await openLiveSessionContext();
    const copy = { ...session };

    await expect(
      app.get(PlayTurnHandler).execute(new PlayTurnCommand(copy, 'Hello?'))
    ).rejects.toThrow(`No live session is open for session ${session.sessionId}`);
    expect(storage.turns.getLatestForSession(session.sessionId)).toBeNull();
    expect(eventKinds(storage, session.sessionId)).toEqual([]);
  });
});
