import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { queueInfluence, sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { CompleteGmTurnCommand } from './complete-gm-turn.command';
import { OpenImplicitTurnCommand } from './open-implicit-turn.command';

afterEach(closeLiveSessionContexts);

describe('CompleteGmTurnHandler', () => {
  it('records the narration, finalizes the influences, updates the recap and completes the turn', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I read the omen.'));
    queueInfluence(storage, turn);

    await expect(
      commandBus.execute(new CompleteGmTurnCommand(session, 'The omen glows.'))
    ).resolves.toEqual({ text: 'The omen glows.' });

    const events = sessionEvents(storage, session.sessionId);
    const [playerInput, gmResponse] = events;
    expect(events.map(({ kind, turnId }) => ({ kind, turnId }))).toEqual([
      { kind: 'player_input', turnId: turn.turnId },
      { kind: 'gm_response', turnId: turn.turnId },
      { kind: 'narrative_influence_recorded', turnId: turn.turnId }
    ]);
    expect(storage.turns.get(turn.turnId)).toMatchObject({
      status: 'completed',
      playerInputEventId: defined(playerInput).eventId,
      gmResponseEventId: defined(gmResponse).eventId
    });
    expect(storage.narrative.pendingNarrativeInfluences.listByTurn(turn.turnId)).toEqual([]);
    expect(storage.campaign.sessions.get(session.sessionId)?.recap).toBe(
      'Player: I read the omen.\nGM: The omen glows.'
    );
    expect(session.turn).toBeUndefined();
  });

  it('refuses when no turn was begun, or only an implicit one is in progress', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    const complete = () => commandBus.execute(new CompleteGmTurnCommand(session, 'The end.'));
    const refusal = "No turn was begun with the player's input: begin a turn first";

    await expect(complete()).rejects.toThrow(refusal);

    const implicit = await commandBus.execute(new OpenImplicitTurnCommand(session, 'roll_dice'));

    await expect(complete()).rejects.toThrow(refusal);
    expect(session.turn).toEqual(implicit);
    expect(storage.turns.get(implicit.turnId)?.status).toBe('in_progress');
    expect(storage.campaign.sessions.get(session.sessionId)?.recap).toBe('');
  });
});
