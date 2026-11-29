import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { CampaignContext } from '@storywarden/shared/domain';
import { SceneUpdatedEvent } from '../../domain/events/scene-updated.event';
import { SessionStartedEvent } from '../../domain/events/session-started.event';
import { DEFAULT_SCENE_STATE } from '../../domain/value-objects/scene';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { EnsureSessionCommand } from './ensure-session.command';

afterEach(closeCampaigns);

const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

async function openCampaign() {
  const fixture = await openCampaigns();
  const campaignId = fixture.campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });
  const campaign: CampaignContext = { campaignId, system };

  return { ...fixture, campaignId, campaign };
}

describe('EnsureSessionHandler', () => {
  it('starts a missing session at the default scene', async () => {
    const { commandBus, sessions, published, campaign, campaignId } = await openCampaign();

    await commandBus.execute(new EnsureSessionCommand(campaign, 'session-1', 'Current Session'));

    expect(sessions.get('session-1')).toMatchObject({
      campaignId,
      title: 'Current Session',
      status: 'open'
    });
    expect(sessions.getSceneState('session-1')).toEqual(DEFAULT_SCENE_STATE);
    expect(published).toEqual([
      new SessionStartedEvent('session-1', campaignId, 'Current Session'),
      new SceneUpdatedEvent('session-1', DEFAULT_SCENE_STATE)
    ]);
  });

  it('keeps an existing session, its title and its scene', async () => {
    const { commandBus, sessions, published, campaign, campaignId } = await openCampaign();
    sessions.ensure({ id: 'session-1', campaignId, title: 'Session 1' });
    sessions.setSceneState('session-1', { ...DEFAULT_SCENE_STATE, title: 'Gate' });

    await commandBus.execute(new EnsureSessionCommand(campaign, 'session-1', 'Current Session'));

    expect(sessions.get('session-1')).toMatchObject({ title: 'Session 1' });
    expect(sessions.getSceneState('session-1')).toMatchObject({ title: 'Gate' });
    expect(published).toEqual([]);
  });

  it('leaves no session behind, and publishes nothing, when its default scene cannot be written', async () => {
    const { commandBus, sessions, published, campaign } = await openCampaign();
    vi.spyOn(sessions, 'setSceneState').mockImplementation(() => {
      throw new Error('disk I/O error');
    });

    await expect(
      commandBus.execute(new EnsureSessionCommand(campaign, 'session-1', 'Current Session'))
    ).rejects.toThrow('disk I/O error');
    expect(sessions.get('session-1')).toBeNull();
    expect(published).toEqual([]);
  });

  it("refuses a session id another campaign's session holds", async () => {
    const { commandBus, campaigns, sessions, campaign } = await openCampaign();
    const otherId = campaigns.create({ name: 'Other', playMode: 'solo', ...system });
    sessions.ensure({ id: 'session-1', campaignId: otherId, title: 'Session 1' });

    await expect(
      commandBus.execute(new EnsureSessionCommand(campaign, 'session-1', 'Current Session'))
    ).rejects.toThrow(`Session session-1 already belongs to campaign ${otherId}`);
    expect(sessions.getSceneState('session-1')).toBeNull();
  });
});
