import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { EnsureTurnCommand } from './ensure-turn.command';

afterEach(closeLiveSessionContexts);

describe('EnsureTurnHandler', () => {
  it("opens an implicit turn, without player input, for the owner's audit", async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });

    const turn = await commandBus.execute(new EnsureTurnCommand(session, 'resolve_check'));

    const stored = defined(storage.turns.getLatestForSession(session.sessionId), 'turn');
    expect(turn).toEqual({ turnId: stored.id, policyVersionId: stored.policyVersionId });
    expect(stored).toMatchObject({ status: 'in_progress', playerInputEventId: null });
    expect(session.turn).toEqual(turn);
    expect(sessionEvents(storage, session.sessionId)).toEqual([
      expect.objectContaining({
        kind: 'implicit_turn_opened',
        payload: { tool: 'resolve_check' },
        visibility: 'owner_audit',
        turnId: turn.turnId
      })
    ]);
  });

  it('answers the turn in progress, begun or implicit, and writes nothing', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    const implicit = await commandBus.execute(new EnsureTurnCommand(session, 'roll_dice'));

    await expect(
      commandBus.execute(new EnsureTurnCommand(session, 'lookup_rules'))
    ).resolves.toEqual(implicit);

    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'));
    const eventsInTurn = sessionEvents(storage, session.sessionId).length;

    await expect(
      commandBus.execute(new EnsureTurnCommand(session, 'lookup_rules'))
    ).resolves.toEqual(turn);
    expect(sessionEvents(storage, session.sessionId)).toHaveLength(eventsInTurn);
  });

  it('opens one implicit turn for tool calls made at once', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });

    const turns = await Promise.all([
      commandBus.execute(new EnsureTurnCommand(session, 'resolve_check')),
      commandBus.execute(new EnsureTurnCommand(session, 'update_scene_state'))
    ]);

    expect(turns[1]).toEqual(turns[0]);
    expect(
      storage.db
        .prepare('SELECT COUNT(*) AS count FROM turns WHERE session_id = ?')
        .get(session.sessionId)
    ).toEqual({ count: 1 });
  });
});
