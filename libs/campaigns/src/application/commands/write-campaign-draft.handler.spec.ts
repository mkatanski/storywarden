import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { CampaignDraftWrittenEvent } from '../../domain/events/campaign-draft-written.event';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import {
  WriteCampaignDraftCommand,
  type CampaignDraft,
  type WriteCampaignDraftInput
} from './write-campaign-draft.command';

const rootDir = '.tmp-campaigns';

/**
 * The campaigns context with one campaign, whose canon drafts may join, and `generateCampaign`,
 * which writes a draft through the command bus.
 */
async function createStudio() {
  const fixture = await openCampaigns();
  const campaignId = fixture.campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });
  const service = {
    generateCampaign: (input: WriteCampaignDraftInput) =>
      fixture.commandBus.execute(new WriteCampaignDraftCommand(input))
  };

  return { ...fixture, service, campaignId };
}

afterEach(async () => {
  await closeCampaigns();
  await fs.rm(rootDir, { recursive: true, force: true });
});

describe('WriteCampaignDraftHandler', () => {
  it('writes a generated campaign draft to local files before canon promotion', async () => {
    const { service } = await createStudio();
    const draft: CampaignDraft = {
      slug: 'bell-of-tides',
      title: 'The Bell of Tides',
      synopsis: 'A ruined abbey calls from below the marsh.'
    };

    const result = await service.generateCampaign({
      rootDir,
      draft
    });

    expect(result.files[0]).toContain('bell-of-tides');
    await expect(fs.readFile(result.files[0], 'utf8')).resolves.toBe(
      '# The Bell of Tides\n\nA ruined abbey calls from below the marsh.\n'
    );
    expect(result.canonPromoted).toBe(false);
  });

  it("promotes the written draft to the named campaign's canon", async () => {
    const { service, canon, campaignId } = await createStudio();
    const draft: CampaignDraft = {
      slug: 'bell-of-tides',
      title: 'The Bell of Tides',
      synopsis: 'A ruined abbey calls from below the marsh.'
    };

    const result = await service.generateCampaign({
      rootDir,
      draft,
      promoteToCampaignId: campaignId
    });

    expect(result.canonPromoted).toBe(true);
    expect(canon.listByCampaign(campaignId)).toEqual([
      {
        id: result.canonEntryId,
        campaignId,
        kind: 'campaign_draft',
        title: 'The Bell of Tides',
        body: '# The Bell of Tides\n\nA ruined abbey calls from below the marsh.\n'
      }
    ]);
  });

  it('publishes each written draft, with its promotion when it joined a canon', async () => {
    const { service, published, campaignId } = await createStudio();
    const promoted = await service.generateCampaign({
      rootDir,
      draft: { slug: 'bell-of-tides', title: 'The Bell of Tides', synopsis: 'Below.' },
      promoteToCampaignId: campaignId
    });
    const written = await service.generateCampaign({
      rootDir,
      draft: { slug: 'salt-road', title: 'The Salt Road', synopsis: 'Along.' }
    });

    expect(published).toEqual([
      new CampaignDraftWrittenEvent('bell-of-tides', promoted.files[0], {
        campaignId,
        canonEntryId: defined(promoted.canonEntryId, 'canon entry id')
      }),
      new CampaignDraftWrittenEvent('salt-road', written.files[0], null)
    ]);
  });

  it('rejects generated campaign slugs that attempt path traversal', async () => {
    const { service } = await createStudio();
    const draft: CampaignDraft = {
      slug: '../../outside',
      title: 'Unsafe Draft',
      synopsis: 'This should stay under the campaign root.'
    };

    await expect(
      service.generateCampaign({
        rootDir,
        draft
      })
    ).rejects.toThrow('Generated campaign slug must be a single safe path segment');
  });

  it('refuses a draft directory that is a symlink leading outside the campaign root', async () => {
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-outside-'));
    const { service } = await createStudio();
    const draft: CampaignDraft = {
      slug: 'linked-draft',
      title: 'Linked Draft',
      synopsis: 'This should not land outside the campaign root.'
    };

    await fs.mkdir(rootDir, { recursive: true });
    await fs.symlink(outsideDir, path.join(rootDir, 'linked-draft'), 'dir');

    await expect(
      service.generateCampaign({
        rootDir,
        draft
      })
    ).rejects.toThrow('Generated campaign path must stay under rootDir');
    await expect(fs.readdir(outsideDir)).resolves.toEqual([]);
  });

  it('removes generated files if canon promotion fails', async () => {
    const { service } = await createStudio();
    const draft: CampaignDraft = {
      slug: 'broken-promotion',
      title: 'Broken Promotion',
      synopsis: 'This should roll back local files.'
    };

    // The canon entry names a campaign that does not exist, so its insert fails.
    await expect(
      service.generateCampaign({
        rootDir,
        draft,
        promoteToCampaignId: 'missing-campaign'
      })
    ).rejects.toThrow('FOREIGN KEY constraint failed');

    await expect(fs.readFile(`${rootDir}/broken-promotion/campaign.md`, 'utf8')).rejects.toThrow();
  });

  it('removes the generated draft and its directory if canon promotion throws', async () => {
    const { service, canon, campaignId } = await createStudio();
    const draft: CampaignDraft = {
      slug: 'failed-canon-write',
      title: 'Failed Canon Write',
      synopsis: 'The canon write fails after the draft is written.'
    };

    vi.spyOn(canon, 'promote').mockImplementation(() => {
      throw new Error('canon write failed');
    });

    await expect(
      service.generateCampaign({
        rootDir,
        draft,
        promoteToCampaignId: campaignId
      })
    ).rejects.toThrow('canon write failed');

    await expect(
      fs.readFile(`${rootDir}/failed-canon-write/campaign.md`, 'utf8')
    ).rejects.toThrow();
    await expect(fs.stat(`${rootDir}/failed-canon-write`)).rejects.toThrow();
  });

  it('rejects duplicate campaign slugs instead of overwriting an existing draft', async () => {
    const { service } = await createStudio();
    const draft: CampaignDraft = {
      slug: 'shared-slug',
      title: 'First Draft',
      synopsis: 'Keep the original file.'
    };

    await service.generateCampaign({
      rootDir,
      draft
    });

    await expect(
      service.generateCampaign({
        rootDir,
        draft
      })
    ).rejects.toThrow('Campaign draft already exists for slug: shared-slug');

    await expect(fs.readFile(`${rootDir}/shared-slug/campaign.md`, 'utf8')).resolves.toBe(
      '# First Draft\n\nKeep the original file.\n'
    );
  });

  it('allows only one concurrent draft creation for the same slug', async () => {
    const { service } = await createStudio();
    const draft: CampaignDraft = {
      slug: 'shared-slug',
      title: 'Concurrent Draft',
      synopsis: 'Only one writer should win.'
    };

    const results = await Promise.allSettled([
      service.generateCampaign({
        rootDir,
        draft
      }),
      service.generateCampaign({
        rootDir,
        draft
      })
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: expect.objectContaining({
        message: 'Campaign draft already exists for slug: shared-slug'
      })
    });
  });
});
