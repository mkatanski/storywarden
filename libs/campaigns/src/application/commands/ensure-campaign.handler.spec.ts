import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { CampaignCreatedEvent } from '../../domain/events/campaign-created.event';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { EnsureCampaignCommand } from './ensure-campaign.command';

afterEach(closeCampaigns);

const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

describe('EnsureCampaignHandler', () => {
  it('creates a missing campaign with its default policy file', async () => {
    const { commandBus, dataDir, published } = await openCampaigns();

    const campaign = await commandBus.execute(
      new EnsureCampaignCommand({
        id: 'camp-1',
        name: 'Local Campaign',
        playMode: 'solo',
        pin,
        locale: 'pl',
        activePolicyVersion: 2
      })
    );

    expect(campaign).toEqual({
      id: 'camp-1',
      name: 'Local Campaign',
      playMode: 'solo',
      ...pin,
      locale: 'pl',
      activePolicyVersion: 2
    });
    await expect(
      fs.readFile(path.join(dataDir, 'campaigns', 'camp-1', 'policy', 'policy.v2.yaml'), 'utf8')
    ).resolves.toContain('locale: pl');
    expect(published).toEqual([new CampaignCreatedEvent('camp-1', pin)]);
  });

  it('rolls a missing campaign back, and publishes nothing, when its policy file cannot be written', async () => {
    const { commandBus, campaigns, policyVersions, policyFiles, published } = await openCampaigns();
    vi.spyOn(policyFiles, 'ensureDefault').mockImplementation(() => {
      throw new Error('disk full');
    });

    await expect(
      commandBus.execute(
        new EnsureCampaignCommand({ id: 'camp-1', name: 'Local Campaign', playMode: 'solo', pin })
      )
    ).rejects.toThrow('disk full');
    expect(campaigns.get('camp-1')).toBeNull();
    expect(policyVersions.listByCampaign('camp-1')).toEqual([]);
    expect(published).toEqual([]);
  });

  it('keeps an existing campaign and its pin, and writes no policy file for it', async () => {
    const { commandBus, campaigns, dataDir, published } = await openCampaigns();
    campaigns.ensure({ id: 'camp-1', name: 'Ashfall', playMode: 'kids', ...pin });

    const campaign = await commandBus.execute(
      new EnsureCampaignCommand({
        id: 'camp-1',
        name: 'Local Campaign',
        playMode: 'solo',
        pin: { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' }
      })
    );

    expect(campaign).toMatchObject({ id: 'camp-1', name: 'Ashfall', playMode: 'kids', ...pin });
    await expect(fs.access(path.join(dataDir, 'campaigns', 'camp-1'))).rejects.toThrow();
    expect(published).toEqual([]);
  });
});
