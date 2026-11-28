import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { GetTurnContextQuery } from './get-turn-context.query';

afterEach(closeLiveSessionContexts);

/** The GM context of a turn of the default campaign, whose pinned pack the startup indexed. */
async function turnContextFor(prompt: string) {
  const { queryBus, session } = await openLiveSessionContext({ request: { playMode: 'mixed' } });

  return queryBus.execute(
    new GetTurnContextQuery(session, {
      prompt,
      recap: 'Player: Hello.\nGM: Welcome.',
      turnId: 'turn-1',
      policyVersionId: 1
    })
  );
}

describe('GetTurnContextHandler', () => {
  it("builds the context of the turn in the campaign's play mode, with the rules sections that match the whole input", async () => {
    const context = await turnContextFor('roll initiative');

    expect(context).toMatchObject({
      turnId: 'turn-1',
      policyVersionId: 1,
      playMode: 'mixed',
      contextPacket: { recap: 'Player: Hello.\nGM: Welcome.' }
    });
    expect(context.contextPacket.rules.map((rule) => rule.title)).toEqual(['Initiative']);
  });

  it("falls back to the sections that match the input's longer words", async () => {
    const context = await turnContextFor('what about combat and checks?');

    expect(context.contextPacket.rules.map((rule) => rule.title).sort()).toEqual([
      'Ability Checks',
      'Initiative'
    ]);
  });

  it('holds no rules when no word of the input matches a section', async () => {
    const context = await turnContextFor('I sing to the moon');

    expect(context.contextPacket.rules).toEqual([]);
  });
});
