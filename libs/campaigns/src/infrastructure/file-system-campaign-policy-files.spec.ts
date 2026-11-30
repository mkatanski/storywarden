import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import YAML from 'yaml';
import { expect } from '@storywarden/shared/testing';
import { DatabaseOptions } from '@storywarden/core/database';
import { buildDefaultCampaignPolicyFileContents } from '../domain/policy/default-policy';
import { campaignPolicySchema } from '../domain/policy/policy.types';
import { FileSystemCampaignPolicyFiles } from './file-system-campaign-policy-files';

const tempDirs: string[] = [];

/** The policy files of a data directory of its own, which holds the database file. */
async function createPolicyFiles() {
  const dataDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'campaign-policy-files-'));
  tempDirs.push(dataDir);

  return {
    dataDir,
    files: new FileSystemCampaignPolicyFiles(
      new DatabaseOptions(path.join(dataDir, 'storywarden.sqlite'))
    )
  };
}

function defaultPolicy(version: number) {
  return campaignPolicySchema.parse(
    YAML.parse(buildDefaultCampaignPolicyFileContents({ locale: 'en', version }))
  );
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fsPromises.rm(dir, { recursive: true, force: true }))
  );
});

describe('FileSystemCampaignPolicyFiles', () => {
  it("writes a policy as its version's file in the campaign folder and reads it back", async () => {
    const { dataDir, files } = await createPolicyFiles();
    const policy = defaultPolicy(2);

    files.write('camp-1', policy);

    expect(
      fs.existsSync(path.join(dataDir, 'campaigns', 'camp-1', 'policy', 'policy.v2.yaml'))
    ).toBe(true);
    expect(files.read('camp-1', 2)).toEqual(policy);
  });

  it('writes the default policy of a version only when its file is missing', async () => {
    const { dataDir, files } = await createPolicyFiles();
    const policyFile = path.join(dataDir, 'campaigns', 'camp-1', 'policy', 'policy.v1.yaml');

    files.ensureDefault('camp-1', { locale: 'en', version: 1 });

    expect(fs.readFileSync(policyFile, 'utf8')).toBe(
      buildDefaultCampaignPolicyFileContents({ locale: 'en', version: 1 })
    );

    files.write('camp-1', {
      ...defaultPolicy(1),
      engine: { ...defaultPolicy(1).engine, locale: 'pl' }
    });
    files.ensureDefault('camp-1', { locale: 'en', version: 1 });

    expect(files.read('camp-1', 1).engine.locale).toBe('pl');
  });

  it('refuses a campaign id that is not a safe path segment and writes nothing', async () => {
    const { dataDir, files } = await createPolicyFiles();

    expect(() => files.read('../x', 1)).toThrow('campaignId must be a single safe path segment');
    expect(() => {
      files.write('../x', defaultPolicy(1));
    }).toThrow('campaignId must be a single safe path segment');
    expect(fs.readdirSync(dataDir)).toEqual([]);
  });
});
