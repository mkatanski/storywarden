import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { DEFAULT_SCENE_STATE } from '../../domain/value-objects/scene';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { GetCampaignQuery } from './get-campaign.query';
import { GetCheckpointQuery } from './get-checkpoint.query';
import { GetOpenSessionQuery } from './get-open-session.query';
import { GetSceneStateQuery } from './get-scene-state.query';
import { GetSessionQuery } from './get-session.query';
import { ListCampaignsQuery } from './list-campaigns.query';

afterEach(closeCampaigns);

const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

describe('the campaign queries', () => {
  it('read a campaign by id, and null for an id without one', async () => {
    const { queryBus, campaigns } = await openCampaigns();
    const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });

    await expect(queryBus.execute(new GetCampaignQuery(campaignId))).resolves.toEqual(
      campaigns.get(campaignId)
    );
    await expect(queryBus.execute(new GetCampaignQuery('missing'))).resolves.toBeNull();
  });

  it('list every campaign with its most recent session, an open one first', async () => {
    const { queryBus, campaigns, sessions } = await openCampaigns();
    const quiet = campaigns.ensure({
      id: 'camp-quiet',
      name: 'Quiet',
      playMode: 'solo',
      ...system
    });
    const busy = campaigns.ensure({ id: 'camp-busy', name: 'Busy', playMode: 'kids', ...system });
    const closedId = sessions.create({ campaignId: busy, title: 'Session 1' });
    sessions.close(closedId);
    const openId = sessions.create({ campaignId: busy, title: 'Session 2' });

    const listings = await queryBus.execute(new ListCampaignsQuery());

    expect(listings.map(({ campaign }) => campaign.id).sort()).toEqual([busy, quiet].sort());
    expect(listings.find(({ campaign }) => campaign.id === quiet)?.latestSession).toBeNull();
    expect(listings.find(({ campaign }) => campaign.id === busy)?.latestSession).toMatchObject({
      id: openId,
      status: 'open'
    });
  });

  it('read a session by id, and refuse an id without one', async () => {
    const { queryBus, campaigns, sessions } = await openCampaigns();
    const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });
    const sessionId = sessions.create({ campaignId, title: 'Session 1' });

    await expect(queryBus.execute(new GetSessionQuery(sessionId))).resolves.toEqual(
      sessions.get(sessionId)
    );
    await expect(queryBus.execute(new GetSessionQuery('missing'))).rejects.toThrow(
      'Missing session: missing'
    );
  });

  it("read the campaign's open session, and null for a campaign without one", async () => {
    const { queryBus, campaigns, sessions } = await openCampaigns();
    const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });
    const otherId = campaigns.create({ name: 'Emberfall', playMode: 'solo', ...system });
    const openSession = (id: string) =>
      queryBus.execute(new GetOpenSessionQuery({ campaignId: id, system }));
    const closedId = sessions.create({ campaignId, title: 'Session 1' });
    sessions.close(closedId);

    await expect(openSession(campaignId)).resolves.toBeNull();

    const openId = sessions.create({ campaignId, title: 'Session 2' });

    await expect(openSession(campaignId)).resolves.toEqual(sessions.get(openId));
    // Another campaign's open session is not its.
    await expect(openSession(otherId)).resolves.toBeNull();
  });

  it("read the session's scene, or the default one", async () => {
    const { queryBus, campaigns, sessions } = await openCampaigns();
    const campaignId = campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });
    const sessionId = sessions.create({ campaignId, title: 'Session 1' });
    const session: SessionContext = { campaignId, system, sessionId };

    await expect(queryBus.execute(new GetSceneStateQuery(session))).resolves.toEqual(
      DEFAULT_SCENE_STATE
    );
    sessions.setSceneState(sessionId, { ...DEFAULT_SCENE_STATE, title: 'Gate' });
    await expect(queryBus.execute(new GetSceneStateQuery(session))).resolves.toMatchObject({
      title: 'Gate'
    });
  });

  it('read a checkpoint of the campaign as it was saved, and null for an id the campaign has not', async () => {
    const { queryBus, campaigns, sessions, checkpoints } = await openCampaigns();
    const campaignOf = (name: string) => {
      const campaignId = campaigns.create({ name, playMode: 'solo', ...system });
      const sessionId = sessions.create({ campaignId, title: 'Session 1' });
      const session: SessionContext = { campaignId, system, sessionId };

      return session;
    };
    const ashfall = campaignOf('Ashfall');
    const emberfall = campaignOf('Emberfall');
    const checkpointId = checkpoints.save({
      campaignId: ashfall.campaignId,
      sessionId: ashfall.sessionId,
      label: 'camp',
      snapshot: { recap: 'Rest.' }
    });

    await expect(queryBus.execute(new GetCheckpointQuery(ashfall, checkpointId))).resolves.toEqual({
      recap: 'Rest.'
    });
    await expect(queryBus.execute(new GetCheckpointQuery(ashfall, 'missing'))).resolves.toBeNull();
    // A checkpoint of another campaign is not found.
    await expect(
      queryBus.execute(new GetCheckpointQuery(emberfall, checkpointId))
    ).resolves.toBeNull();
  });
});
