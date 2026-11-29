import { afterEach, describe, it } from 'vitest';
import { EndSessionCommand } from '@storywarden/campaigns';
import { defined, expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { OpenImplicitTurnCommand } from './open-implicit-turn.command';

afterEach(closeLiveSessionContexts);

describe('OpenImplicitTurnHandler', () => {
  it("opens an implicit turn, without player input, for the owner's audit", async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });

    const turn = await commandBus.execute(new OpenImplicitTurnCommand(session, 'resolve_check'));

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

  it('refuses while a turn is in progress, and writes nothing', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I listen.'));

    await expect(
      commandBus.execute(new OpenImplicitTurnCommand(session, 'roll_dice'))
    ).rejects.toThrow(`Turn ${turn.turnId} is still in progress: complete or fail it first`);
    expect(sessionEvents(storage, session.sessionId).map(({ kind }) => kind)).toEqual([
      'player_input'
    ]);
  });

  it('opens no turn in a session that ended', async () => {
    const { commandBus, storage, session } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    await commandBus.execute(new EndSessionCommand(session));

    await expect(
      commandBus.execute(new OpenImplicitTurnCommand(session, 'roll_dice'))
    ).rejects.toThrow(`Cannot start turn for session ${session.sessionId}: the session has ended`);
    expect(storage.turns.getLatestForSession(session.sessionId)).toBeNull();
    expect(session.turn).toBeUndefined();
  });
});
