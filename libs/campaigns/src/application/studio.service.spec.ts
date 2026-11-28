import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { gameDatabaseOn } from '@storywarden/core/testing';
import { SqliteCampaignRepository } from '../infrastructure/persistence/sqlite-campaign.repository';
import { SqliteCanonRepository } from '../infrastructure/persistence/sqlite-canon.repository';
import { StudioService, type CampaignDraft } from './studio.service';

const rootDir = '.tmp-campaigns';

/** A studio service on an in-memory database with one campaign, whose canon drafts may join. */
function createStudio() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const database = gameDatabaseOn(db);
  const canon = new SqliteCanonRepository(database);
  const campaignId = new SqliteCampaignRepository(database).create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });

  return { service: new StudioService(canon), canon, campaignId };
}

/** A draft generator that always writes `draft`. */
function draftOf(draft: CampaignDraft) {
  return () => Promise.resolve(draft);
}

afterEach(async () => {
  await fs.rm(rootDir, { recursive: true, force: true });
});

describe('studio service', () => {
  it('writes a generated campaign draft to local files before canon promotion', async () => {
    const { service } = createStudio();
    const generateDraft = draftOf({
      slug: 'bell-of-tides',
      title: 'The Bell of Tides',
      synopsis: 'A ruined abbey calls from below the marsh.'
    });

    const result = await service.generateCampaign({
      rootDir,
      theme: 'mysterious ruins',
      playMode: 'solo',
      generateDraft
    });

    expect(result.files[0]).toContain('bell-of-tides');
    await expect(fs.readFile(result.files[0], 'utf8')).resolves.toBe(
      '# The Bell of Tides\n\nA ruined abbey calls from below the marsh.\n'
    );
    expect(result.canonPromoted).toBe(false);
  });

  it("promotes the written draft to the named campaign's canon", async () => {
    const { service, canon, campaignId } = createStudio();
    const generateDraft = draftOf({
      slug: 'bell-of-tides',
      title: 'The Bell of Tides',
      synopsis: 'A ruined abbey calls from below the marsh.'
    });

    const result = await service.generateCampaign({
      rootDir,
      theme: 'mysterious ruins',
      playMode: 'solo',
      generateDraft,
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

  it('rejects generated campaign slugs that attempt path traversal', async () => {
    const { service } = createStudio();
    const generateDraft = draftOf({
      slug: '../../outside',
      title: 'Unsafe Draft',
      synopsis: 'This should stay under the campaign root.'
    });

    await expect(
      service.generateCampaign({
        rootDir,
        theme: 'unsafe paths',
        playMode: 'solo',
        generateDraft
      })
    ).rejects.toThrow('Generated campaign slug must be a single safe path segment');
  });

  it('refuses a draft directory that is a symlink leading outside the campaign root', async () => {
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-outside-'));
    const { service } = createStudio();
    const generateDraft = draftOf({
      slug: 'linked-draft',
      title: 'Linked Draft',
      synopsis: 'This should not land outside the campaign root.'
    });

    await fs.mkdir(rootDir, { recursive: true });
    await fs.symlink(outsideDir, path.join(rootDir, 'linked-draft'), 'dir');

    await expect(
      service.generateCampaign({
        rootDir,
        theme: 'symlink escape',
        playMode: 'solo',
        generateDraft
      })
    ).rejects.toThrow('Generated campaign path must stay under rootDir');
    await expect(fs.readdir(outsideDir)).resolves.toEqual([]);
  });

  it('removes generated files if canon promotion fails', async () => {
    const { service } = createStudio();
    const generateDraft = draftOf({
      slug: 'broken-promotion',
      title: 'Broken Promotion',
      synopsis: 'This should roll back local files.'
    });

    // The canon entry names a campaign that does not exist, so its insert fails.
    await expect(
      service.generateCampaign({
        rootDir,
        theme: 'rollback',
        playMode: 'solo',
        generateDraft,
        promoteToCampaignId: 'missing-campaign'
      })
    ).rejects.toThrow('FOREIGN KEY constraint failed');

    await expect(fs.readFile(`${rootDir}/broken-promotion/campaign.md`, 'utf8')).rejects.toThrow();
  });

  it('removes the generated draft and its directory if canon promotion throws', async () => {
    const { service, canon, campaignId } = createStudio();
    const generateDraft = draftOf({
      slug: 'sync-broken-promotion',
      title: 'Sync Broken Promotion',
      synopsis: 'The canon repository throws before returning a promise.'
    });

    vi.spyOn(canon, 'promote').mockImplementation(() => {
      throw new Error('canon write failed');
    });

    await expect(
      service.generateCampaign({
        rootDir,
        theme: 'rollback',
        playMode: 'solo',
        generateDraft,
        promoteToCampaignId: campaignId
      })
    ).rejects.toThrow('canon write failed');

    await expect(
      fs.readFile(`${rootDir}/sync-broken-promotion/campaign.md`, 'utf8')
    ).rejects.toThrow();
    await expect(fs.stat(`${rootDir}/sync-broken-promotion`)).rejects.toThrow();
  });

  it('rejects duplicate campaign slugs instead of overwriting an existing draft', async () => {
    const { service } = createStudio();
    const generateDraft = draftOf({
      slug: 'shared-slug',
      title: 'First Draft',
      synopsis: 'Keep the original file.'
    });

    await service.generateCampaign({
      rootDir,
      theme: 'first',
      playMode: 'solo',
      generateDraft
    });

    await expect(
      service.generateCampaign({
        rootDir,
        theme: 'second',
        playMode: 'solo',
        generateDraft
      })
    ).rejects.toThrow('Campaign draft already exists for slug: shared-slug');

    await expect(fs.readFile(`${rootDir}/shared-slug/campaign.md`, 'utf8')).resolves.toBe(
      '# First Draft\n\nKeep the original file.\n'
    );
  });

  it('allows only one concurrent draft creation for the same slug', async () => {
    const { service } = createStudio();
    const generateDraft = draftOf({
      slug: 'shared-slug',
      title: 'Concurrent Draft',
      synopsis: 'Only one writer should win.'
    });

    const results = await Promise.allSettled([
      service.generateCampaign({
        rootDir,
        theme: 'first',
        playMode: 'solo',
        generateDraft
      }),
      service.generateCampaign({
        rootDir,
        theme: 'second',
        playMode: 'solo',
        generateDraft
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
