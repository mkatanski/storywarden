import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { CampaignCreatedEvent } from '../../domain/events/campaign-created.event';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { CreateCampaignCommand } from './create-campaign.command';

afterEach(closeCampaigns);

const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

describe('CreateCampaignHandler', () => {
  it('creates the campaign pinned to the module, with its first policy version and file', async () => {
    const { commandBus, campaigns, policyVersions, dataDir, published } = await openCampaigns();

    const campaign = await commandBus.execute(
      new CreateCampaignCommand({ name: 'Ashfall', playMode: 'kids', pin })
    );

    expect(campaign).toEqual({
      id: expect.any(String),
      name: 'Ashfall',
      playMode: 'kids',
      ...pin,
      locale: 'en',
      activePolicyVersion: 1
    });
    expect(campaigns.get(campaign.id)).toEqual(campaign);
    expect(policyVersions.listByCampaign(campaign.id)).toEqual([
      expect.objectContaining({ version: 1, status: 'active' })
    ]);
    await expect(
      fs.readFile(path.join(dataDir, 'campaigns', campaign.id, 'policy', 'policy.v1.yaml'), 'utf8')
    ).resolves.toContain('locale: en');
    expect(published).toEqual([new CampaignCreatedEvent(campaign.id, pin)]);
  });

  it('rolls the campaign back, and publishes nothing, when its policy file cannot be written', async () => {
    const { commandBus, campaigns, policyFiles, published } = await openCampaigns();
    vi.spyOn(policyFiles, 'ensureDefault').mockImplementation(() => {
      throw new Error('disk full');
    });

    await expect(
      commandBus.execute(new CreateCampaignCommand({ name: 'Ashfall', playMode: 'solo', pin }))
    ).rejects.toThrow('disk full');
    expect(campaigns.list()).toEqual([]);
    expect(published).toEqual([]);
  });
});
