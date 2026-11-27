import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../../support/expect.js';
import { StudioService } from '#domains/campaign/drafts/studio-service.js';
import { promiseTry } from '#shared/promise-try.js';

const rootDir = '.tmp-campaigns';

afterEach(async () => {
  await fs.rm(rootDir, { recursive: true, force: true });
});

describe('studio service', () => {
  it('writes a generated campaign draft to local files before canon promotion', async () => {
    const service = new StudioService({
      generateDraft: () =>
        Promise.resolve({
          slug: 'bell-of-tides',
          title: 'The Bell of Tides',
          synopsis: 'A ruined abbey calls from below the marsh.'
        })
    });

    const result = await service.generateCampaign({
      rootDir,
      theme: 'mysterious ruins',
      playMode: 'solo'
    });

    expect(result.files[0]).toContain('bell-of-tides');
    await expect(fs.readFile(result.files[0], 'utf8')).resolves.toBe(
      '# The Bell of Tides\n\nA ruined abbey calls from below the marsh.\n'
    );
    expect(result.canonPromoted).toBe(false);
  });

  it('rejects generated campaign slugs that attempt path traversal', async () => {
    const service = new StudioService({
      generateDraft: () =>
        Promise.resolve({
          slug: '../../outside',
          title: 'Unsafe Draft',
          synopsis: 'This should stay under the campaign root.'
        })
    });

    await expect(
      service.generateCampaign({
        rootDir,
        theme: 'unsafe paths',
        playMode: 'solo'
      })
    ).rejects.toThrow('Generated campaign slug must be a single safe path segment');
  });

  it('refuses a draft directory that is a symlink leading outside the campaign root', async () => {
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-outside-'));
    const service = new StudioService({
      generateDraft: () =>
        Promise.resolve({
          slug: 'linked-draft',
          title: 'Linked Draft',
          synopsis: 'This should not land outside the campaign root.'
        })
    });

    await fs.mkdir(rootDir, { recursive: true });
    await fs.symlink(outsideDir, path.join(rootDir, 'linked-draft'), 'dir');

    await expect(
      service.generateCampaign({
        rootDir,
        theme: 'symlink escape',
        playMode: 'solo'
      })
    ).rejects.toThrow('Generated campaign path must stay under rootDir');
    await expect(fs.readdir(outsideDir)).resolves.toEqual([]);
  });

  it('removes generated files if canon promotion fails', async () => {
    const service = new StudioService({
      generateDraft: () =>
        Promise.resolve({
          slug: 'broken-promotion',
          title: 'Broken Promotion',
          synopsis: 'This should roll back local files.'
        }),
      promoteDraft: () =>
        promiseTry(() => {
          throw new Error('canon unavailable');
        })
    });

    await expect(
      service.generateCampaign({
        rootDir,
        theme: 'rollback',
        playMode: 'solo'
      })
    ).rejects.toThrow('canon unavailable');

    await expect(fs.readFile(`${rootDir}/broken-promotion/campaign.md`, 'utf8')).rejects.toThrow();
  });

  it('removes the generated draft and its directory if canon promotion throws synchronously', async () => {
    const service = new StudioService({
      generateDraft: () =>
        Promise.resolve({
          slug: 'sync-broken-promotion',
          title: 'Sync Broken Promotion',
          synopsis: 'The canon repository throws before returning a promise.'
        }),
      promoteDraft: () => {
        throw new Error('canon write failed');
      }
    });

    await expect(
      service.generateCampaign({
        rootDir,
        theme: 'rollback',
        playMode: 'solo'
      })
    ).rejects.toThrow('canon write failed');

    await expect(
      fs.readFile(`${rootDir}/sync-broken-promotion/campaign.md`, 'utf8')
    ).rejects.toThrow();
    await expect(fs.stat(`${rootDir}/sync-broken-promotion`)).rejects.toThrow();
  });

  it('rejects duplicate campaign slugs instead of overwriting an existing draft', async () => {
    const service = new StudioService({
      generateDraft: () =>
        Promise.resolve({
          slug: 'shared-slug',
          title: 'First Draft',
          synopsis: 'Keep the original file.'
        })
    });

    await service.generateCampaign({
      rootDir,
      theme: 'first',
      playMode: 'solo'
    });

    await expect(
      service.generateCampaign({
        rootDir,
        theme: 'second',
        playMode: 'solo'
      })
    ).rejects.toThrow('Campaign draft already exists for slug: shared-slug');

    await expect(fs.readFile(`${rootDir}/shared-slug/campaign.md`, 'utf8')).resolves.toBe(
      '# First Draft\n\nKeep the original file.\n'
    );
  });

  it('allows only one concurrent draft creation for the same slug', async () => {
    const service = new StudioService({
      generateDraft: () =>
        Promise.resolve({
          slug: 'shared-slug',
          title: 'Concurrent Draft',
          synopsis: 'Only one writer should win.'
        })
    });

    const results = await Promise.allSettled([
      service.generateCampaign({
        rootDir,
        theme: 'first',
        playMode: 'solo'
      }),
      service.generateCampaign({
        rootDir,
        theme: 'second',
        playMode: 'solo'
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
