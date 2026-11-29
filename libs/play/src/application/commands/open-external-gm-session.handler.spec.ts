import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { CreateCampaignCommand, StartSessionCommand } from '@storywarden/campaigns';
import { ImportCharacterCommand } from '@storywarden/characters';
import { closeHostConnections, openHostConnection } from '../../testing/host-connection';
import { campaignContextOf } from '../play-contexts';
import { BeginGmTurnCommand } from './begin-gm-turn.command';
import { OpenExternalGmSessionCommand } from './open-external-gm-session.command';
import { PlayTurnCommand } from './play-turn.command';

afterEach(closeHostConnections);

/** A context with an `example-fantasy` campaign, and the apprentice scout in it unless told not. */
async function openCampaign({ withCharacter = true } = {}) {
  const context = await openHostConnection();
  const campaign = await context.commandBus.execute(
    new CreateCampaignCommand({
      name: 'Ashfall',
      playMode: 'solo',
      pin: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
    })
  );

  if (withCharacter) {
    await context.commandBus.execute(
      new ImportCharacterCommand(campaignContextOf(campaign), null, 'apprentice-scout')
    );
  }

  return { ...context, campaign };
}

function sessionsOf(context: Awaited<ReturnType<typeof openCampaign>>) {
  return context.storage.campaign.sessions.listByCampaign(context.campaign.id);
}

describe('OpenExternalGmSessionHandler', () => {
  it("starts the campaign's first session and opens it for an external GM", async () => {
    const context = await openCampaign();

    const opened = await context.commandBus.execute(
      new OpenExternalGmSessionCommand(context.campaign)
    );

    expect(opened.ok).toBe(true);
    const { session, title, resumed, campaign } = defined(opened.ok ? opened.value : undefined);
    expect({ title, resumed, campaignId: campaign.id }).toEqual({
      title: 'Session 1',
      resumed: false,
      campaignId: context.campaign.id
    });
    expect(sessionsOf(context).map(({ id, status }) => ({ id, status }))).toEqual([
      { id: session.sessionId, status: 'open' }
    ]);
    // An external GM drives it: no internal GM narrates, and the GM begins its turns itself.
    await expect(
      context.commandBus.execute(new PlayTurnCommand(session, 'Hello!'))
    ).rejects.toThrow(`Session ${session.sessionId} has no internal GM: an external GM drives it`);
    const { turn } = await context.commandBus.execute(new BeginGmTurnCommand(session, 'Hello!'));
    expect(session.turn).toEqual(turn);
  });

  it("picks up the campaign's open session", async () => {
    const context = await openCampaign();
    const { sessionId } = await context.commandBus.execute(
      new StartSessionCommand(campaignContextOf(context.campaign))
    );

    const opened = await context.commandBus.execute(
      new OpenExternalGmSessionCommand(context.campaign)
    );

    expect(opened).toMatchObject({ ok: true, value: { resumed: true, session: { sessionId } } });
    expect(sessionsOf(context)).toHaveLength(1);
  });

  it('opens no session for a campaign without a playable character', async () => {
    const context = await openCampaign({ withCharacter: false });

    await expect(
      context.commandBus.execute(new OpenExternalGmSessionCommand(context.campaign))
    ).resolves.toEqual({
      ok: false,
      error: { kind: 'no_playable_character', campaignId: context.campaign.id }
    });
    expect(sessionsOf(context)).toEqual([]);
  });
});
