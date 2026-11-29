import { afterEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import type { CampaignContext } from '@storywarden/shared/domain';
import { SessionStartedEvent } from '../../domain/events/session-started.event';
import type { SceneState } from '../../domain/scene.types';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { StartSessionCommand } from './start-session.command';

afterEach(closeCampaigns);

const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

const ruins: SceneState = {
  locationId: 'ruins',
  title: 'Ruins',
  summary: 'Broken pillars.',
  activeNpcIds: [],
  openThreads: [],
  round: 0
};

async function openCampaign() {
  const fixture = await openCampaigns();
  const campaignId = fixture.campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });
  const campaign: CampaignContext = { campaignId, system };

  return { ...fixture, campaignId, campaign };
}

describe('StartSessionHandler', () => {
  it("starts a campaign's first session, as Session 1, with an empty recap and no scene", async () => {
    const { commandBus, sessions, published, campaign, campaignId } = await openCampaign();

    const started = await commandBus.execute(new StartSessionCommand(campaign));

    expect(started).toEqual({ sessionId: expect.any(String), title: 'Session 1', resumed: false });
    expect(sessions.get(started.sessionId)).toMatchObject({
      campaignId,
      title: 'Session 1',
      recap: '',
      status: 'open'
    });
    expect(sessions.getSceneState(started.sessionId)).toBeNull();
    expect(published).toEqual([
      new SessionStartedEvent(started.sessionId, campaignId, 'Session 1')
    ]);
  });

  it('resumes the open session, and writes and publishes nothing', async () => {
    const { commandBus, sessions, published, campaign, campaignId } = await openCampaign();
    const openId = sessions.create({ campaignId, title: 'Session 4' });

    await expect(commandBus.execute(new StartSessionCommand(campaign))).resolves.toEqual({
      sessionId: openId,
      title: 'Session 4',
      resumed: true
    });
    expect(sessions.listByCampaign(campaignId)).toHaveLength(1);
    expect(published).toEqual([]);
  });

  it('numbers the next session after the earlier ones, with the newest one carried over', async () => {
    const { commandBus, sessions, campaign, campaignId } = await openCampaign();
    const firstId = sessions.create({ campaignId, title: 'Session 1' });
    sessions.updateRecap(firstId, 'They rested.');
    sessions.setSceneState(firstId, ruins);
    sessions.close(firstId);

    const started = await commandBus.execute(new StartSessionCommand(campaign));
    const next = defined(sessions.get(started.sessionId), 'started session');

    expect(started.title).toBe('Session 2');
    expect(next.recap).toBe('They rested.');
    expect(sessions.getSceneState(started.sessionId)).toEqual(ruins);
  });

  it('leaves no session behind, and publishes nothing, when its carry-over cannot be written', async () => {
    const { commandBus, sessions, published, campaign, campaignId } = await openCampaign();
    const firstId = sessions.create({ campaignId, title: 'Session 1' });
    sessions.updateRecap(firstId, 'They rested.');
    sessions.setSceneState(firstId, ruins);
    sessions.close(firstId);
    // The scene is the last of the three writes, after the session row and the recap.
    vi.spyOn(sessions, 'setSceneState').mockImplementation(() => {
      throw new Error('disk I/O error');
    });

    await expect(commandBus.execute(new StartSessionCommand(campaign))).rejects.toThrow(
      'disk I/O error'
    );
    expect(sessions.listByCampaign(campaignId).map((session) => session.id)).toEqual([firstId]);
    expect(published).toEqual([]);
  });
});
