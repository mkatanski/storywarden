import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createPersistentToolRegistry } from '#use-cases/tool-server/persistent-tool-registry.js';
import { DEFAULT_SYSTEMS_ROOT } from '#domains/game-system/module-root.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fsPromises.rm(dir, { recursive: true, force: true }))
  );
});

describe('createPersistentToolRegistry system path containment', () => {
  it('rejects an escaping system id before creating the database', async () => {
    const tempDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'codex-dm-registry-paths-'));
    tempDirs.push(tempDir);
    const dataFile = path.join(tempDir, 'nested', 'codex-dm.sqlite');

    expect(() =>
      createPersistentToolRegistry({
        campaignId: 'campaign-1',
        dataFile,
        systemsRoot: DEFAULT_SYSTEMS_ROOT,
        systemId: '..',
        systemVersion: '0.2.0',
        sessionId: 'session-1'
      })
    ).toThrow(/escapes systems root/);
    expect(fs.existsSync(path.dirname(dataFile))).toBe(false);
  });
});
