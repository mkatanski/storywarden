import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { parseGmInput } from '../../testing/gm-input';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { DraftCampaignCommand } from './draft-campaign.command';
import { OpenLiveSessionCommand, type OpenLiveSessionRequest } from './open-live-session.command';
import { PlayTurnCommand } from './play-turn.command';

afterEach(closeLiveSessionContexts);

describe('OpenLiveSessionHandler', () => {
  it.each<[string, OpenLiveSessionRequest]>([
    ['another play mode', { playMode: 'solo' }],
    ['no play mode', {}]
  ])(
    "plays an existing campaign in its own play mode when opened with %s, in the GM's input and the draft agent's prompt",
    async (_, request) => {
      // The first opening creates the default campaign as a `kids` campaign.
      const { commandBus, scripted } = await openLiveSessionContext({
        request: { playMode: 'kids' }
      });
      const { session } = await commandBus.execute(new OpenLiveSessionCommand(request));
      const playModes: string[] = [];
      scripted.queueRuns(({ input }) => {
        playModes.push(parseGmInput(input).playMode);
        return 'The children cheer.';
      });
      scripted.queueOutputs({ title: 'Bell Abbey', synopsis: 'A bell rings below.' });

      await commandBus.execute(new PlayTurnCommand(session, 'Hello!'));
      await commandBus.execute(new DraftCampaignCommand(session, 'bells'));

      expect(playModes).toEqual(['kids']);
      expect(scripted.generateRequests).toEqual([
        expect.objectContaining({
          input: expect.stringContaining('Match the requested play mode: kids.')
        })
      ]);
    }
  );

  it('opens a session an external GM drives without an internal GM, and keeps its turn', async () => {
    const { commandBus, session, scripted } = await openLiveSessionContext({
      request: { gm: 'external' }
    });

    expect(scripted.sessions).toEqual([]);
    await expect(commandBus.execute(new PlayTurnCommand(session, 'Hello!'))).rejects.toThrow(
      `Session ${session.sessionId} has no internal GM: an external GM drives it`
    );

    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'Hello!'));

    expect(session.turn).toEqual(turn);
  });
});
