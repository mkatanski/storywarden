import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { closeHostConnections, openHostConnection } from '../../testing/host-connection';
import { HostToolRegistries } from './host-tool-registries';

afterEach(closeHostConnections);

const ashfall = {
  systemId: 'example-fantasy',
  systemVersion: '0.2.0',
  name: 'Ashfall',
  playMode: 'solo'
};

const created = z.object({ campaign: z.object({ id: z.string() }) });

function campaignCount({ storage }: Awaited<ReturnType<typeof openHostConnection>>) {
  return storage.db.prepare('SELECT COUNT(*) AS count FROM campaigns').get();
}

describe('HostCampaignTools', () => {
  it('lists every installed system module', async () => {
    const { tools } = await openHostConnection();

    const { systems } = z
      .object({ systems: z.array(z.object({ id: z.string(), version: z.string() })) })
      .parse(await tools.execute('list_systems', {}));

    expect(systems.map(({ id, version }) => `${id}@${version}`)).toEqual(
      expect.arrayContaining(['srd5e-basic@1.0.0', 'example-fantasy@0.2.0'])
    );
  });

  it('creates a campaign with its policy file and chooses it, with no session yet', async () => {
    const context = await openHostConnection();

    const result = await context.tools.execute('create_campaign', ashfall);

    const { campaign } = created.parse(result);
    expect(result).toEqual({
      campaign: {
        id: campaign.id,
        name: 'Ashfall',
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        playMode: 'solo'
      },
      session: null
    });
    expect(
      fs.existsSync(
        path.join(context.storage.dataDir, 'campaigns', campaign.id, 'policy', 'policy.v1.yaml')
      )
    ).toBe(true);
    await expect(context.tools.execute('get_play_status', {})).resolves.toMatchObject({
      campaign: { id: campaign.id },
      session: null
    });
    await expect(context.tools.execute('list_campaigns', {})).resolves.toEqual({
      campaigns: [expect.objectContaining({ id: campaign.id, latestSession: null })]
    });
  });

  it('creates nothing for a system that is not installed, or a blank name', async () => {
    const context = await openHostConnection();

    await expect(
      context.tools.execute('create_campaign', { ...ashfall, systemId: 'nope' })
    ).rejects.toThrow('Installed system not found: nope@0.2.0; see list_systems.');
    await expect(
      context.tools.execute('create_campaign', { ...ashfall, name: '  ' })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool create_campaign: /);
    expect(campaignCount(context)).toEqual({ count: 0 });
  });

  it('chooses an existing campaign, and refuses an id no campaign has', async () => {
    const context = await openHostConnection();
    const { campaign } = created.parse(await context.tools.execute('create_campaign', ashfall));
    const other = context.app.get(HostToolRegistries).connect();

    await expect(other.execute('choose_campaign', { campaignId: 'nope' })).rejects.toThrow(
      'Campaign not found: nope; see list_campaigns.'
    );
    await expect(other.execute('choose_campaign', { campaignId: campaign.id })).resolves.toEqual({
      campaign: expect.objectContaining({ id: campaign.id, name: 'Ashfall' }),
      session: null
    });
    await expect(other.execute('get_play_status', {})).resolves.toMatchObject({
      campaign: { id: campaign.id }
    });
  });

  it('keeps the open session when the connection chooses the campaign it plays', async () => {
    const { tools } = await openHostConnection();
    const { campaign } = created.parse(await tools.execute('create_campaign', ashfall));
    await tools.execute('import_character', { templateId: 'apprentice-scout' });
    const { session } = z
      .object({ session: z.object({ id: z.string(), title: z.string() }) })
      .parse(await tools.execute('open_session', {}));

    await expect(tools.execute('choose_campaign', { campaignId: campaign.id })).resolves.toEqual({
      campaign: expect.objectContaining({ id: campaign.id }),
      session: { id: session.id, title: session.title }
    });
    await expect(tools.execute('list_campaigns', {})).resolves.toEqual({
      campaigns: [
        expect.objectContaining({
          id: campaign.id,
          latestSession: { title: 'Session 1', status: 'open' }
        })
      ]
    });
  });
});
