import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createPersistentToolRegistry } from './persistent-tool-registry';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fsPromises.rm(dir, { recursive: true, force: true }))
  );
});

describe('createPersistentToolRegistry path containment', () => {
  it('rejects an escaping system id before creating the database', async () => {
    const tempDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'codex-dm-registry-paths-'));
    tempDirs.push(tempDir);
    const dataFile = path.join(tempDir, 'nested', 'codex-dm.sqlite');

    await expect(
      createPersistentToolRegistry({
        campaignId: 'campaign-1',
        dataFile,
        systemsRoot: REPO_SYSTEMS_ROOT,
        systemId: '..',
        systemVersion: '0.2.0',
        sessionId: 'session-1'
      })
    ).rejects.toThrow(/escapes systems root/);
    expect(fs.existsSync(path.dirname(dataFile))).toBe(false);
  });

  it('rejects a campaign id that is not a safe path segment before creating the database', async () => {
    const tempDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'codex-dm-registry-paths-'));
    tempDirs.push(tempDir);
    const dataFile = path.join(tempDir, 'nested', 'codex-dm.sqlite');

    await expect(
      createPersistentToolRegistry({
        campaignId: '../campaign-1',
        dataFile,
        systemsRoot: REPO_SYSTEMS_ROOT,
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        sessionId: 'session-1'
      })
    ).rejects.toThrow('campaignId must be a single safe path segment');
    expect(fs.existsSync(path.dirname(dataFile))).toBe(false);
  });
});
