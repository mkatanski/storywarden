import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { rollDiceThroughTools, sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from '../commands/begin-gm-turn.command';
import { CompleteGmTurnCommand } from '../commands/complete-gm-turn.command';
import { GetGmSessionBriefQuery } from './get-gm-session-brief.query';

afterEach(closeLiveSessionContexts);

describe('GetGmSessionBriefHandler', () => {
  it('holds the standing instructions every turn of the session carries, in the policy locale', async () => {
    const { commandBus, queryBus, session } = await openLiveSessionContext({
      request: { playMode: 'kids', gm: 'external' }
    });

    const brief = await queryBus.execute(new GetGmSessionBriefQuery(session));
    const { brief: turnBrief } = await commandBus.execute(
      new BeginGmTurnCommand(session, 'I wave at the ferryman.')
    );

    expect(brief).toEqual({
      instructions: turnBrief.instructions,
      locale: 'en',
      recap: '',
      recentDialogue: []
    });
    expect(brief.instructions).toContain('Session play mode: kids');
  });

  it("holds where the story stands: the session's recap and recent dialogue, and writes nothing", async () => {
    const { commandBus, queryBus, session, storage } = await openLiveSessionContext({
      request: { gm: 'external' }
    });
    await commandBus.execute(new BeginGmTurnCommand(session, 'I wave at the ferryman.'));
    await commandBus.execute(new CompleteGmTurnCommand(session, 'He waves back.'));
    const events = sessionEvents(storage, session.sessionId);

    const brief = await queryBus.execute(new GetGmSessionBriefQuery(session));

    expect(brief).toMatchObject({
      recap: 'Player: I wave at the ferryman.\nGM: He waves back.',
      recentDialogue: ['Player: I wave at the ferryman.', 'GM: He waves back.']
    });
    expect(sessionEvents(storage, session.sessionId)).toEqual(events);
  });

  it('holds the last exchange however many tool events came after it', async () => {
    const context = await openLiveSessionContext({ request: { gm: 'external' } });
    const { commandBus, queryBus, session } = context;
    await commandBus.execute(new BeginGmTurnCommand(session, 'I wave at the ferryman.'));
    await rollDiceThroughTools(context, 9);
    await commandBus.execute(new CompleteGmTurnCommand(session, 'He waves back.'));
    await rollDiceThroughTools(context, 9);

    const brief = await queryBus.execute(new GetGmSessionBriefQuery(session));

    expect(brief.recentDialogue).toEqual(['Player: I wave at the ferryman.', 'GM: He waves back.']);
  });
});
