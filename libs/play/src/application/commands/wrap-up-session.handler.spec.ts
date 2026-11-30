import { afterEach, describe, it, vi } from 'vitest';
import { ImportCharacterCommand } from '@storywarden/characters';
import { defined, expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { sessionEvents, sessionTurns } from '../../testing/session-records';
import { ExplainTurnQuery } from '../queries/explain-turn.query';
import { GetLifecycleContextHandler } from '../queries/get-lifecycle-context.handler';
import { PlayTurnCommand } from './play-turn.command';
import { WrapUpSessionCommand } from './wrap-up-session.command';

afterEach(closeLiveSessionContexts);

/**
 * A live session whose GM started a fight in its last turn: the campaign's scout fights alone in
 * the encounter `ford`. Hands back the turn's id.
 */
async function openSessionInCombat() {
  const context = await openLiveSessionContext();
  const { commandBus, storage, session, scripted } = context;
  const { characterId } = await commandBus.execute(
    new ImportCharacterCommand(session, null, 'apprentice-scout')
  );
  const scout = { kind: 'character', id: characterId };
  scripted.queueRuns({
    toolCalls: [
      {
        name: 'start_combat',
        arguments: {
          encounterId: 'ford',
          counterKey: 'round',
          combatants: [
            { combatantId: characterId, displayName: 'Scout', subject: scout, sideKey: 'party' }
          ],
          initiativeOrder: [{ combatantId: characterId, rank: 1, score: 12 }],
          activeCombatantId: characterId
        }
      }
    ],
    reply: 'Steel rings at the ford.'
  });
  await commandBus.execute(new PlayTurnCommand(session, 'I draw my blade.'));
  const fightTurnId = defined(sessionTurns(storage, session.sessionId)[0], 'the fight').id;

  return { ...context, fightTurnId };
}

/** The events the session logged after `turnId`'s, each with its turn, oldest first. */
function eventsAfterTurn(
  storage: Parameters<typeof sessionEvents>[0],
  sessionId: string,
  turnId: string
) {
  const events = sessionEvents(storage, sessionId);
  const lastOfTurn = events.findLastIndex((event) => event.turnId === turnId);

  return events.slice(lastOfTurn + 1).map(({ kind, turnId: turn }) => [kind, turn]);
}

describe('WrapUpSessionHandler', () => {
  it('fails for a session whose row is gone, and narrates nothing', async () => {
    const { commandBus, storage, session, scripted } = await openLiveSessionContext();
    storage.db.prepare('DELETE FROM sessions WHERE id = ?').run(session.sessionId);

    await expect(commandBus.execute(new WrapUpSessionCommand(session))).rejects.toThrow(
      `Missing session: ${session.sessionId}`
    );
    expect(scripted.inputs).toEqual([]);
  });

  it('ends the session and reports wrap_up_failed when the brief cannot be built, without narrating', async () => {
    const { app, commandBus, storage, session, scripted } = await openLiveSessionContext();
    vi.spyOn(app.get(GetLifecycleContextHandler), 'execute').mockRejectedValueOnce(
      new Error('The policy file is broken.')
    );

    await expect(commandBus.execute(new WrapUpSessionCommand(session))).resolves.toEqual({
      kind: 'wrap_up_failed',
      message: 'The policy file is broken.'
    });
    expect(sessionEvents(storage, session.sessionId).map(({ kind }) => kind)).toEqual([
      'session_wrap_up_started',
      'session_wrap_up_failed'
    ]);
    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('closed');
    expect(scripted.inputs).toEqual([]);
    // The session ended once: a second wrap-up answers already_ended.
    await expect(commandBus.execute(new WrapUpSessionCommand(session))).resolves.toEqual({
      kind: 'already_ended'
    });
  });

  it('lets the GM end the fight in the wrap-up, in an implicit turn that ends before the session does', async () => {
    const { commandBus, queryBus, storage, session, scripted, fightTurnId } =
      await openSessionInCombat();
    scripted.queueRuns({
      inputIncludes: ['Lifecycle kind: session_wrap_up'],
      toolCalls: [
        { name: 'end_combat', arguments: { encounterId: 'ford' } },
        { name: 'save_checkpoint', arguments: { label: 'after-the-ford' } }
      ],
      reply: 'The fight is over, and the river runs quiet.'
    });

    await expect(commandBus.execute(new WrapUpSessionCommand(session))).resolves.toEqual({
      kind: 'wrapped_up',
      wrapUp: { text: 'The fight is over, and the river runs quiet.' }
    });

    const [, wrapUp] = sessionTurns(storage, session.sessionId);
    const implicitId = defined(wrapUp, "the wrap-up's implicit turn").id;
    expect(sessionTurns(storage, session.sessionId)).toEqual([
      expect.objectContaining({ id: fightTurnId, status: 'completed' }),
      { id: implicitId, status: 'completed', playerInputEventId: null, gmResponseEventId: null }
    ]);
    // The wrap-up's own entries carry no turn; the GM's changes carry the implicit one.
    expect(eventsAfterTurn(storage, session.sessionId, fightTurnId)).toEqual([
      ['session_wrap_up_started', null],
      ['implicit_turn_opened', implicitId],
      ['progression_committed', implicitId],
      ['checkpoint_saved', implicitId],
      ['session_wrap_up_completed', null]
    ]);
    expect(scripted.toolCalls.at(-2)).toMatchObject({
      name: 'end_combat',
      result: { ok: true, cadence: { activeEncounter: null } }
    });
    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('closed');
    expect(session.turn).toBeUndefined();

    // /explain-turn shows the implicit turn, with the tool that opened it.
    const dossier = defined(await queryBus.execute(new ExplainTurnQuery(session, 'latest')));
    expect(dossier).toMatchObject({
      turnId: implicitId,
      playerInputEventId: null,
      gmResponseEventId: null
    });
    expect(dossier.audit).toEqual([
      expect.objectContaining({ kind: 'implicit_turn_opened', payload: { tool: 'end_combat' } })
    ]);
  });

  it('ends the implicit turn of a wrap-up that fails, and the session with it', async () => {
    const { commandBus, storage, session, scripted, fightTurnId } = await openSessionInCombat();
    scripted.queueRuns(async ({ callTool }) => {
      await callTool('end_combat', { encounterId: 'ford' });
      throw new Error('The GM lost the thread.');
    });

    await expect(commandBus.execute(new WrapUpSessionCommand(session))).resolves.toEqual({
      kind: 'wrap_up_failed',
      message: 'The GM lost the thread.'
    });

    const implicitId = defined(sessionTurns(storage, session.sessionId)[1], 'the turn').id;
    expect(sessionTurns(storage, session.sessionId)).toEqual([
      expect.objectContaining({ id: fightTurnId, status: 'completed' }),
      expect.objectContaining({ id: implicitId, status: 'completed' })
    ]);
    expect(eventsAfterTurn(storage, session.sessionId, fightTurnId)).toEqual([
      ['session_wrap_up_started', null],
      ['implicit_turn_opened', implicitId],
      ['progression_committed', implicitId],
      ['session_wrap_up_failed', null]
    ]);
    expect(storage.campaign.sessions.get(session.sessionId)?.status).toBe('closed');
    expect(session.turn).toBeUndefined();
  });
});
